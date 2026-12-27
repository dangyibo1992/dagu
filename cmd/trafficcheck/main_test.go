// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func tiB(n int64) int64 { return n << 40 }

// validSnapshot returns a fresh, matched snapshot of a partially used package that
// consumes one TiB per day, so 2 TiB remain and depletion is 2 days away.
func validSnapshot() snapshot {
	return snapshot{
		Account:     "123456789012",
		Region:      "ap-east-1",
		SKU:         "traffic_package_10tib",
		GeneratedAt: time.Date(2025, 1, 15, 12, 0, 0, 0, asiaShanghai),
		Package: packageInfo{
			ID:        "demo-01",
			Bytes:     packageBytes,
			ExpiresAt: time.Date(2025, 2, 15, 0, 0, 0, 0, asiaShanghai),
		},
		UsedBytes: tiB(8),
		DailyUsed: []int64{tiB(1), tiB(1), tiB(1), tiB(1), tiB(1), tiB(1), tiB(1)},
	}
}

func validOptions() options {
	return options{
		Account:       "123456789012",
		Region:        "ap-east-1",
		SKU:           "traffic_package_10tib",
		ThresholdDays: 7,
	}
}

func TestEvaluate(t *testing.T) {
	now := time.Date(2025, 1, 15, 12, 0, 0, 0, asiaShanghai)

	tests := []struct {
		name     string
		mutate   func(*snapshot)
		optMut   func(*options)
		wantOK   bool
		wantRec  string
		wantDate string
		wantSub  string
	}{
		{
			name:     "purchase within the threshold",
			wantOK:   true,
			wantRec:  recommendPurchase,
			wantDate: "2025-01-17",
			wantSub:  "within the 7-day purchase threshold",
		},
		{
			name: "hold beyond the threshold",
			mutate: func(s *snapshot) {
				s.UsedBytes = tiB(4) // 6 TiB left at 100 GiB/day is 61.44 days.
				for i := range s.DailyUsed {
					s.DailyUsed[i] = 100 << 30
				}
			},
			wantOK:   true,
			wantRec:  recommendHold,
			wantDate: "2025-03-17",
			wantSub:  "beyond the 7-day purchase threshold",
		},
		{
			name: "purchase exactly at the threshold boundary",
			mutate: func(s *snapshot) {
				s.UsedBytes = tiB(3) // 7 TiB left at 1 TiB/day is exactly 7 days.
			},
			wantOK:   true,
			wantRec:  recommendPurchase,
			wantDate: "2025-01-22",
		},
		{
			name: "purchase immediately when the package is depleted",
			mutate: func(s *snapshot) {
				s.UsedBytes = packageBytes
			},
			wantOK:   true,
			wantRec:  recommendPurchase,
			wantDate: "2025-01-15",
			wantSub:  "the current package is depleted",
		},
		{
			name: "fresh snapshot exactly 24h old is still valid",
			mutate: func(s *snapshot) {
				s.GeneratedAt = now.Add(-maxAge)
			},
			wantOK:  true,
			wantRec: recommendPurchase,
		},
		{
			name: "snapshot within the future clock skew is valid",
			mutate: func(s *snapshot) {
				s.GeneratedAt = now.Add(-maxFutureSkew)
			},
			wantOK:  true,
			wantRec: recommendPurchase,
		},
		{
			name: "fail closed on a mismatched account",
			mutate: func(s *snapshot) {
				s.Account = "999999999999"
			},
			wantRec: recommendNone,
			wantSub: "account",
		},
		{
			name: "fail closed on a mismatched region",
			mutate: func(s *snapshot) {
				s.Region = "cn-north-1"
			},
			wantRec: recommendNone,
			wantSub: "region",
		},
		{
			name: "fail closed on a mismatched SKU",
			mutate: func(s *snapshot) {
				s.SKU = "traffic_package_5tib"
			},
			wantRec: recommendNone,
			wantSub: "SKU",
		},
		{
			name: "fail closed on a package size other than 10 TiB",
			mutate: func(s *snapshot) {
				s.Package.Bytes = tiB(5)
			},
			wantRec: recommendNone,
			wantSub: "10 TiB",
		},
		{
			name: "fail closed on a missing package size",
			mutate: func(s *snapshot) {
				s.Package.Bytes = 0
			},
			wantRec: recommendNone,
			wantSub: "package size is missing",
		},
		{
			name: "fail closed on a missing package expiry",
			mutate: func(s *snapshot) {
				s.Package.ExpiresAt = time.Time{}
			},
			wantRec: recommendNone,
			wantSub: "expires_at is missing",
		},
		{
			name: "fail closed on an expired package",
			mutate: func(s *snapshot) {
				s.Package.ExpiresAt = now.Add(-time.Hour)
			},
			wantRec: recommendNone,
			wantSub: "expired",
		},
		{
			name: "fail closed on a missing snapshot timestamp",
			mutate: func(s *snapshot) {
				s.GeneratedAt = time.Time{}
			},
			wantRec: recommendNone,
			wantSub: "generated_at is missing",
		},
		{
			name: "fail closed on a stale snapshot",
			mutate: func(s *snapshot) {
				s.GeneratedAt = now.Add(-25 * time.Hour)
			},
			wantRec: recommendNone,
			wantSub: "stale",
		},
		{
			name: "fail closed on a snapshot from the future",
			mutate: func(s *snapshot) {
				s.GeneratedAt = now.Add(time.Hour)
			},
			wantRec: recommendNone,
			wantSub: "in the future",
		},
		{
			name: "fail closed on six daily values",
			mutate: func(s *snapshot) {
				s.DailyUsed = s.DailyUsed[:6]
			},
			wantRec: recommendNone,
			wantSub: "exactly 7",
		},
		{
			name: "fail closed on eight daily values",
			mutate: func(s *snapshot) {
				s.DailyUsed = append(s.DailyUsed, tiB(1))
			},
			wantRec: recommendNone,
			wantSub: "exactly 7",
		},
		{
			name: "fail closed on a negative daily value",
			mutate: func(s *snapshot) {
				s.DailyUsed[3] = -1
			},
			wantRec: recommendNone,
			wantSub: "negative",
		},
		{
			name: "fail closed on zero usage",
			mutate: func(s *snapshot) {
				for i := range s.DailyUsed {
					s.DailyUsed[i] = 0
				}
			},
			wantRec: recommendNone,
			wantSub: "zero usage",
		},
		{
			name: "fail closed on negative used bytes",
			mutate: func(s *snapshot) {
				s.UsedBytes = -1
			},
			wantRec: recommendNone,
			wantSub: "used_bytes is negative",
		},
		{
			name: "fail closed when used bytes exceed the package",
			mutate: func(s *snapshot) {
				s.UsedBytes = packageBytes + 1
			},
			wantRec: recommendNone,
			wantSub: "exceeds the package size",
		},
		{
			name: "fail closed on a pending order",
			mutate: func(s *snapshot) {
				s.PendingOrders = 1
			},
			wantRec: recommendNone,
			wantSub: "pending orders",
		},
		{
			name: "fail closed on negative pending orders",
			mutate: func(s *snapshot) {
				s.PendingOrders = -1
			},
			wantRec: recommendNone,
			wantSub: "pending_orders is negative",
		},
		{
			name: "fail closed on unused reserve packages",
			mutate: func(s *snapshot) {
				s.UnusedReserve = 2
			},
			wantRec: recommendNone,
			wantSub: "reserve",
		},
		{
			name: "fail closed on negative unused reserves",
			mutate: func(s *snapshot) {
				s.UnusedReserve = -3
			},
			wantRec: recommendNone,
			wantSub: "unused_reserves is negative",
		},
		{
			name: "fail closed on a zero threshold",
			optMut: func(o *options) {
				o.ThresholdDays = 0
			},
			wantRec: recommendNone,
			wantSub: "must be positive",
		},
		{
			name: "fail closed on a negative threshold",
			optMut: func(o *options) {
				o.ThresholdDays = -1
			},
			wantRec: recommendNone,
			wantSub: "must be positive",
		},
		{
			name: "fail closed without an expected account",
			optMut: func(o *options) {
				o.Account = ""
			},
			wantRec: recommendNone,
			wantSub: "--account",
		},
		{
			name: "fail closed without an expected region",
			optMut: func(o *options) {
				o.Region = ""
			},
			wantRec: recommendNone,
			wantSub: "--region",
		},
		{
			name: "fail closed without an expected SKU",
			optMut: func(o *options) {
				o.SKU = ""
			},
			wantRec: recommendNone,
			wantSub: "--sku",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s := validSnapshot()
			if tt.mutate != nil {
				tt.mutate(&s)
			}
			opts := validOptions()
			if tt.optMut != nil {
				tt.optMut(&opts)
			}

			res, ok := evaluate(s, opts, now)

			assert.Equal(t, tt.wantOK, ok)
			assert.Equal(t, tt.wantRec, res.Recommendation)
			if tt.wantSub != "" {
				assert.Contains(t, res.Reason, tt.wantSub)
			}
			if tt.wantDate != "" {
				assert.Equal(t, tt.wantDate, res.ForecastDate)
			}
			if tt.wantOK {
				assert.NotEmpty(t, res.DedupKey)
				assert.Equal(t, opts.ThresholdDays, res.ThresholdDays)
			} else {
				assert.Empty(t, res.DedupKey)
				assert.Empty(t, res.ForecastDate)
			}
		})
	}
}

func TestEvaluateForecastNumbers(t *testing.T) {
	now := time.Date(2025, 1, 15, 12, 0, 0, 0, asiaShanghai)
	s := validSnapshot()
	s.UsedBytes = tiB(4) // 6 TiB left, rate 100 GiB/day, days left 61.44.
	for i := range s.DailyUsed {
		s.DailyUsed[i] = 100 << 30
	}

	res, ok := evaluate(s, validOptions(), now)
	assert.True(t, ok)
	assert.Equal(t, tiB(6), res.Remaining)
	assert.Equal(t, int64(100<<30), res.DailyRate)
	assert.InDelta(t, 61.44, res.DaysLeft, 1e-9)
}

func TestDedupKey(t *testing.T) {
	a := dedupKey(validSnapshot())

	// The same package yields the same key across snapshot times.
	b := validSnapshot()
	b.GeneratedAt = b.GeneratedAt.Add(48 * time.Hour)
	assert.Equal(t, a, dedupKey(b))
	assert.Len(t, a, 32)

	// A new package instance yields a new key.
	expired := validSnapshot()
	expired.Package.ExpiresAt = expired.Package.ExpiresAt.Add(24 * time.Hour)
	assert.NotEqual(t, a, dedupKey(expired))

	otherAccount := validSnapshot()
	otherAccount.Account = "999999999999"
	assert.NotEqual(t, a, dedupKey(otherAccount))
}

func TestDepletionDate(t *testing.T) {
	// 18:00 UTC is already 02:00 of the next day in Asia/Shanghai.
	now := time.Date(2025, 1, 15, 18, 0, 0, 0, time.UTC)
	assert.Equal(t, "2025-01-16", depletionDate(now, 0.1))

	// The horizon cap keeps the date math from overflowing.
	assert.Len(t, depletionDate(now, 1e13), 10)
}

func TestParseFlags(t *testing.T) {
	fs := flag.NewFlagSet("trafficcheck", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	opts, err := parseFlags(fs, []string{
		"--account", "a1", "--region", "r1", "--sku", "s1", "--threshold-days", "3",
	})
	assert.NoError(t, err)
	assert.Equal(t, options{Account: "a1", Region: "r1", SKU: "s1", ThresholdDays: 3}, opts)

	fs = flag.NewFlagSet("trafficcheck", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	opts, err = parseFlags(fs, nil)
	assert.NoError(t, err)
	assert.Empty(t, opts.Account)
	assert.Equal(t, 7, opts.ThresholdDays)

	fs = flag.NewFlagSet("trafficcheck", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	_, err = parseFlags(fs, []string{"--nope"})
	assert.Error(t, err)
}

func TestCheck(t *testing.T) {
	now := time.Date(2025, 1, 15, 12, 0, 0, 0, asiaShanghai)

	in, err := json.Marshal(validSnapshot())
	assert.NoError(t, err)

	var out bytes.Buffer
	code := check(bytes.NewReader(in), &out, validOptions(), now)
	assert.Equal(t, 0, code)

	var res result
	assert.NoError(t, json.Unmarshal(out.Bytes(), &res))
	assert.Equal(t, recommendPurchase, res.Recommendation)
	assert.Equal(t, "2025-01-17", res.ForecastDate)
	assert.NotEmpty(t, res.DedupKey)
	assert.Equal(t, tiB(2), res.Remaining)
	assert.Equal(t, tiB(1), res.DailyRate)
	assert.InDelta(t, 2, res.DaysLeft, 1e-9)
	assert.Equal(t, 7, res.ThresholdDays)

	// A stale snapshot fails closed with a nonzero exit code.
	stale := validSnapshot()
	stale.GeneratedAt = now.Add(-25 * time.Hour)
	staleIn, err := json.Marshal(stale)
	assert.NoError(t, err)

	out.Reset()
	code = check(bytes.NewReader(staleIn), &out, validOptions(), now)
	assert.Equal(t, 1, code)

	res = result{}
	assert.NoError(t, json.Unmarshal(out.Bytes(), &res))
	assert.Equal(t, recommendNone, res.Recommendation)
	assert.Empty(t, res.DedupKey)
	assert.Contains(t, res.Reason, "stale")

	// Invalid JSON fails closed.
	out.Reset()
	code = check(strings.NewReader("{not json"), &out, validOptions(), now)
	assert.Equal(t, 1, code)

	res = result{}
	assert.NoError(t, json.Unmarshal(out.Bytes(), &res))
	assert.Equal(t, recommendNone, res.Recommendation)
	assert.Contains(t, res.Reason, "invalid snapshot JSON")

	// Trailing data after the JSON object fails closed.
	trailing := append(append([]byte{}, in...), []byte(" {}")...)
	out.Reset()
	code = check(bytes.NewReader(trailing), &out, validOptions(), now)
	assert.Equal(t, 1, code)

	res = result{}
	assert.NoError(t, json.Unmarshal(out.Bytes(), &res))
	assert.Equal(t, recommendNone, res.Recommendation)
	assert.Contains(t, res.Reason, "trailing data")
}

func TestMissingCounters(t *testing.T) {
	s := validSnapshot()
	raw, err := json.Marshal(s)
	assert.NoError(t, err)
	for _, key := range []string{"used_bytes", "pending_orders", "unused_reserves"} {
		var fields map[string]json.RawMessage
		assert.NoError(t, json.Unmarshal(raw, &fields))
		delete(fields, key)
		for range 2 {
			msg, err := json.Marshal(fields)
			assert.NoError(t, err)
			var out bytes.Buffer
			assert.Equal(t, 1, check(bytes.NewReader(msg), &out, validOptions(), s.GeneratedAt), key)
			assert.NotContains(t, out.String(), "purchase")
			fields[key] = json.RawMessage("null")
		}
	}
	other := s
	other.Package.ID = "demo-02"
	assert.NotEqual(t, dedupKey(s), dedupKey(other))
	other.Package.ID = ""
	_, ok := evaluate(other, validOptions(), s.GeneratedAt)
	assert.False(t, ok)
	advice, ok := evaluate(s, validOptions(), s.GeneratedAt.Add(18*time.Hour))
	assert.True(t, ok)
	assert.Equal(t, 1.25, advice.DaysLeft)
	assert.Equal(t, "2025-01-17", advice.ForecastDate)
}
