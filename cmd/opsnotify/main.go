// SPDX-License-Identifier: GPL-3.0-or-later
// Command opsnotify sends a short plain text notification via the configured webhook.
package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

func main() {
	v, ok, err := opssettings.Lookup("webhook")
	if err != nil || !ok {
		fmt.Fprintln(os.Stderr, "webhook unavailable")
		os.Exit(1)
	}
	buf, err := io.ReadAll(io.LimitReader(os.Stdin, 16385))
	if err != nil || len(buf) > 16384 || strings.TrimSpace(string(buf)) == "" || opssettings.Notify(context.Background(), v, string(buf)) != nil {
		fmt.Fprintln(os.Stderr, "notification failed")
		os.Exit(1)
	}
}
