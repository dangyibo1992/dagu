// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package fileutil

import (
	"io"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

type testOutput struct{ io.Writer }

func (testOutput) Flush() error      { return nil }
func (testOutput) FlushIfDue() error { return nil }

func TestLogTimes(t *testing.T) {
	p := filepath.Join(t.TempDir(), "step.out")
	if LogTimes(p, 1, 1) != nil {
		t.Fatal("old log must not have times")
	}
	for _, parts := range [][]string{{"one", "\n\ntw"}, {"o\n", "three"}} {
		f, e := os.OpenFile(p, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
		if e != nil {
			t.Fatal(e)
		}
		out := WithLogTimes(testOutput{f}, f)
		for _, s := range parts {
			if _, err := out.Write([]byte(s)); err != nil {
				t.Fatal(err)
			}
		}
		if err := out.FlushIfDue(); err != nil {
			t.Fatal(err)
		}
		if err := out.(io.Closer).Close(); err != nil {
			t.Fatal(err)
		}
		if err := f.Close(); err != nil {
			t.Fatal(err)
		}
	}
	all := LogTimes(p, 1, 4)
	if all == nil || (*all)[0] <= 0 || !slices.IsSorted(*all) {
		t.Fatal(all)
	}
	page := LogTimes(p, 3, 2)
	if page == nil || !slices.Equal(*page, (*all)[2:]) || LogTimes(p, 1, 5) != nil {
		t.Fatal("unaligned timestamps")
	}
	b, _ := os.ReadFile(p)
	if string(b) != "one\n\ntwo\nthree" {
		t.Fatal(string(b))
	}
}
