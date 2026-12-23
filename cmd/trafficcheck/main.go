// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Command trafficcheck forecasts the depletion of a 10 TiB traffic package
// and advises whether to purchase a new one before it runs out.
//
// It reads one usage snapshot as JSON on stdin, verifies it against the
// explicitly expected account, region, and SKU, and prints one advisory JSON
// object on stdout. The check is purely offline and advisory: it never
// contacts a provider API and never orders or pays for anything.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"os"
	"strings"
	"time"
)

const (
	// packageBytes is the only supported package size: exactly 10 TiB.
	packageBytes int64 = 10 << 40
	// maxAge is how much older than now a snapshot may be before it is stale.
	maxAge = 24 * time.Hour
	// maxFutureSkew tolerates small clock differences between the snapshot
	// exporter and this host.
	maxFutureSkew = 5 * time.Minute
	// historyDays is the number of daily byte values the forecast needs.
	historyDays = 7
	// maxForecastDays caps the depletion horizon so the date math cannot
	// overflow when the usage rate is near zero.
	maxForecastDays = 36500
)

// Recommendation values of the advisory.
const (
	recommendPurchase = "purchase"
	recommendHold     = "hold"
	recommendNone     = "none"
)

// asiaShanghai is a fixed zone because Asia/Shanghai has no DST; a fixed
// offset keeps the forecast deterministic on hosts without tzdata.
var asiaShanghai = time.FixedZone("Asia/Shanghai", 8*60*60)

// packageInfo describes the current traffic package instance in the snapshot.
type packageInfo struct {
	ID        string    `json:"id"`
	Bytes     int64     `json:"bytes"`
	ExpiresAt time.Time `json:"expires_at"`
}

// snapshot is the traffic package usage snapshot read from stdin.
type snapshot struct {
	Account       string      `json:"account"`
	Region        string      `json:"region"`
	SKU           string      `json:"sku"`
	GeneratedAt   time.Time   `json:"generated_at"`
	Package       packageInfo `json:"package"`
	UsedBytes     int64       `json:"used_bytes"`
	DailyUsed     []int64     `json:"daily_used_bytes"`
	PendingOrders int64       `json:"pending_orders"`
	UnusedReserve int64       `json:"unused_reserves"`
}

// options are the explicitly expected values verified against the snapshot.
type options struct {
	Account       string
	Region        string
	SKU           string
	ThresholdDays int
}

// result is the advisory JSON object printed to stdout.
type result struct {
	Recommendation string  `json:"recommendation"`
	Reason         string  `json:"reason"`
	DedupKey       string  `json:"dedup_key,omitempty"`
	ForecastDate   string  `json:"forecast_depletion_date,omitempty"`
	DaysLeft       float64 `json:"days_left,omitempty"`
	DailyRate      int64   `json:"daily_rate_bytes,omitempty"`
	Remaining      int64   `json:"remaining_bytes,omitempty"`
	ThresholdDays  int     `json:"threshold_days,omitempty"`
}

func main() {
	opts, err := parseFlags(flag.CommandLine, os.Args[1:])
	if err != nil {
		// flag.CommandLine exits on its own for parse errors; this only
		// guards unexpected failures.
		os.Exit(2)
	}
	os.Exit(check(os.Stdin, os.Stdout, opts, time.Now()))
}

// parseFlags defines and parses the command-line flags.
func parseFlags(fs *flag.FlagSet, args []string) (options, error) {
	var opts options
	fs.StringVar(&opts.Account, "account", "", "expected account ID the snapshot must match")
	fs.StringVar(&opts.Region, "region", "", "expected region the snapshot must match")
	fs.StringVar(&opts.SKU, "sku", "", "expected SKU the snapshot must match")
	fs.IntVar(&opts.ThresholdDays, "threshold-days", 7, "advise a purchase when depletion is within this many days (must be positive)")
	if err := fs.Parse(args); err != nil {
		return options{}, err
	}
	return opts, nil
}

// check reads one snapshot from r, prints the advisory JSON to w, and returns
// the process exit code: 0 for a valid advisory, 1 when the check fails
// closed.
func check(r io.Reader, w io.Writer, opts options, now time.Time) int {
	dec := json.NewDecoder(r)
	// Zero is a valid count. Distinguish it from an absent or null value.
	var wire struct {
		snapshot
		Used     *int64   `json:"used_bytes"`
		Pending  *int64   `json:"pending_orders"`
		Reserves *int64   `json:"unused_reserves"`
		History  []*int64 `json:"daily_used_bytes"`
	}
	dec.DisallowUnknownFields()
	if err := dec.Decode(&wire); err != nil {
		return failClosed(w, fmt.Sprintf("invalid snapshot JSON: %v", err))
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return failClosed(w, "trailing data after the snapshot JSON object")
	}
	if wire.Used == nil || wire.Pending == nil || wire.Reserves == nil {
		return failClosed(w, "used_bytes, pending_orders and unused_reserves must be explicit integers")
	}
	s := wire.snapshot
	s.UsedBytes, s.PendingOrders, s.UnusedReserve = *wire.Used, *wire.Pending, *wire.Reserves
	for _, v := range wire.History {
		if v == nil {
			return failClosed(w, "null daily usage")
		}
		s.DailyUsed = append(s.DailyUsed, *v)
	}
	res, ok := evaluate(s, opts, now)
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	if err := enc.Encode(res); err != nil {
		return 1
	}
	if !ok {
		return 1
	}
	return 0
}

// failClosed prints a "none" advisory with the given reason and returns the
// fail-closed exit code.
func failClosed(w io.Writer, reason string) int {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	if err := enc.Encode(result{Recommendation: recommendNone, Reason: reason}); err != nil {
		return 1
	}
	return 1
}

// evaluate verifies the snapshot against the expected values and forecasts
// depletion. ok is false when the check fails closed; the result then carries
// the "none" recommendation and no dedup key.
func evaluate(s snapshot, opts options, now time.Time) (result, bool) {
	if reason := verify(s, opts, now); reason != "" {
		return result{Recommendation: recommendNone, Reason: reason}, false
	}

	remaining := s.Package.Bytes - s.UsedBytes
	sum := int64(0)
	for _, v := range s.DailyUsed {
		sum += v
	}
	rate := float64(sum) / float64(historyDays)
	daysLeft := 0.0
	if remaining > 0 {
		daysLeft = float64(remaining) / rate
	}
	date := depletionDate(s.GeneratedAt, daysLeft)
	daysLeft = max(0, daysLeft-now.Sub(s.GeneratedAt).Hours()/24)

	reason := fmt.Sprintf(
		"remaining %d bytes at ~%d bytes/day deplete on %s (Asia/Shanghai), %s the %d-day purchase threshold",
		remaining, int64(rate), date, within(daysLeft, opts.ThresholdDays), opts.ThresholdDays)
	if remaining == 0 {
		reason = fmt.Sprintf("the current package is depleted: %d of %d bytes used", s.UsedBytes, s.Package.Bytes)
	}
	rec := recommendHold
	if daysLeft <= float64(opts.ThresholdDays) {
		rec = recommendPurchase
	}

	return result{
		Recommendation: rec,
		Reason:         reason,
		DedupKey:       dedupKey(s),
		ForecastDate:   date,
		DaysLeft:       daysLeft,
		DailyRate:      int64(rate),
		Remaining:      remaining,
		ThresholdDays:  opts.ThresholdDays,
	}, true
}

// within words the forecast against the threshold for the advisory reason.
func within(daysLeft float64, thresholdDays int) string {
	if daysLeft <= float64(thresholdDays) {
		return "within"
	}
	return "beyond"
}

// verify checks every fail-closed rule and returns the failure reason, or ""
// when the snapshot is usable. The checks run in a fixed order so a snapshot
// that breaks several rules always fails with the same reason.
func verify(s snapshot, opts options, now time.Time) string {
	switch {
	case opts.Account == "":
		return "no expected account given (--account)"
	case opts.Region == "":
		return "no expected region given (--region)"
	case opts.SKU == "":
		return "no expected SKU given (--sku)"
	case opts.ThresholdDays <= 0:
		return fmt.Sprintf("threshold days must be positive, got %d", opts.ThresholdDays)
	case s.Account != opts.Account:
		return fmt.Sprintf("snapshot account %q does not match the expected account %q", s.Account, opts.Account)
	case s.Region != opts.Region:
		return fmt.Sprintf("snapshot region %q does not match the expected region %q", s.Region, opts.Region)
	case s.SKU != opts.SKU:
		return fmt.Sprintf("snapshot SKU %q does not match the expected SKU %q", s.SKU, opts.SKU)
	case strings.TrimSpace(s.Package.ID) == "":
		return "current package ID is missing"
	case s.Package.Bytes == 0:
		return "snapshot package size is missing"
	case s.Package.Bytes != packageBytes:
		return fmt.Sprintf("snapshot package size %d is not the expected 10 TiB (%d bytes)", s.Package.Bytes, packageBytes)
	case s.Package.ExpiresAt.IsZero():
		return "snapshot package expires_at is missing"
	case !s.Package.ExpiresAt.After(now):
		return fmt.Sprintf("current package expired at %s", s.Package.ExpiresAt.Format(time.RFC3339))
	case s.GeneratedAt.IsZero():
		return "snapshot generated_at is missing"
	case now.Sub(s.GeneratedAt) < -maxFutureSkew:
		return fmt.Sprintf("snapshot generated_at %s is in the future", s.GeneratedAt.Format(time.RFC3339))
	case now.Sub(s.GeneratedAt) > maxAge:
		return fmt.Sprintf("snapshot generated_at %s is stale (older than 24h)", s.GeneratedAt.Format(time.RFC3339))
	case len(s.DailyUsed) != historyDays:
		return fmt.Sprintf("daily_used_bytes must hold exactly %d daily values, got %d", historyDays, len(s.DailyUsed))
	}
	// maxDaily bounds one value so summing historyDays of them cannot overflow.
	const maxDaily = math.MaxInt64 / historyDays
	sum := int64(0)
	for _, v := range s.DailyUsed {
		switch {
		case v < 0:
			return "daily_used_bytes contains a negative value"
		case v > maxDaily:
			return "daily_used_bytes contains an implausibly large value"
		}
		sum += v
	}
	switch {
	case sum == 0:
		return "zero usage in the last 7 days; cannot forecast depletion"
	case s.UsedBytes < 0:
		return "used_bytes is negative"
	case s.UsedBytes > s.Package.Bytes:
		return fmt.Sprintf("used_bytes %d exceeds the package size %d", s.UsedBytes, s.Package.Bytes)
	case s.PendingOrders < 0:
		return "pending_orders is negative"
	case s.PendingOrders > 0:
		return fmt.Sprintf("%d pending orders; resolve them before purchasing", s.PendingOrders)
	case s.UnusedReserve < 0:
		return "unused_reserves is negative"
	case s.UnusedReserve > 0:
		return fmt.Sprintf("%d unused reserve packages; consume them before purchasing", s.UnusedReserve)
	}
	return ""
}

// depletionDate converts a fractional days-left value into the calendar date
// on which the package depletes, in Asia/Shanghai.
func depletionDate(now time.Time, daysLeft float64) string {
	if daysLeft > maxForecastDays {
		daysLeft = maxForecastDays
	}
	return now.Add(time.Duration(daysLeft * float64(24*time.Hour))).In(asiaShanghai).Format("2006-01-02")
}

// dedupKey derives a deterministic notification dedup key bound to the
// current package: runs against the same package produce the same key, and a
// new package produces a new one.
func dedupKey(s snapshot) string {
	identity := fmt.Sprintf("traffic-package|%q|%q|%q|%q|%d|%s",
		s.Account, s.Region, s.SKU, s.Package.ID, s.Package.Bytes, s.Package.ExpiresAt.UTC().Format(time.RFC3339))
	sum := sha256.Sum256([]byte(identity))
	return hex.EncodeToString(sum[:])[:32]
}
