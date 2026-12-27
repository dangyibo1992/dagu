// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/upgrade"
	"github.com/spf13/cobra"
)

// Keep old invocations parseable so each receives the manual deployment
// guidance, including explicit versions, dry runs and forced installs.
var upgradeFlags = []commandLineFlag{
	{name: "check", isBool: true, hidden: true},
	{name: "version", shorthand: "v", hidden: true},
	{name: "dry-run", isBool: true, hidden: true},
	{name: "backup", isBool: true, hidden: true},
	{name: "yes", shorthand: "y", isBool: true, hidden: true},
	{name: "force", shorthand: "f", isBool: true, hidden: true},
	{name: "pre-release", isBool: true, hidden: true},
}

// Upgrade keeps legacy update attempts disabled. The preflight subcommand
// only inspects local state, without contacting a release service.
func Upgrade() *cobra.Command {
	cmd := &cobra.Command{
		Use:          "upgrade [flags]",
		Short:        "Show how to update this independent Dagu fork",
		Long:         upgrade.ManualUpdateReason,
		SilenceUsage: true,
		RunE: func(*cobra.Command, []string) error {
			_, reason := upgrade.CanSelfUpgrade()
			return errors.New(reason)
		},
	}
	initFlags(cmd, upgradeFlags...)
	cmd.AddCommand(upgradePreflight())
	return cmd
}

// confirmAction prompts the user for confirmation, defaulting to no.
func confirmAction(prompt string) bool {
	return confirm(prompt, false)
}

// confirm prompts the user for a yes or no answer. An empty answer picks
// defaultYes; an unreadable one picks no.
func confirm(prompt string, defaultYes bool) bool {
	choices := "[y/N]"
	if defaultYes {
		choices = "[Y/n]"
	}
	fmt.Printf("%s %s: ", prompt, choices)

	response, err := readLine(os.Stdin)
	if err != nil {
		return false
	}

	switch strings.ToLower(strings.TrimSpace(response)) {
	case "":
		return defaultYes
	case "y", "yes":
		return true
	default:
		return false
	}
}

// readLine reads one line from r, without its newline. It reads a byte at a
// time, so the input after the line stays for the next prompt. A line that
// ends without a newline is an error.
func readLine(r io.Reader) (string, error) {
	var line []byte
	b := make([]byte, 1)
	for {
		n, err := r.Read(b)
		if n > 0 {
			if b[0] == '\n' {
				return string(line), nil
			}
			line = append(line, b[0])
		}
		if err != nil {
			return string(line), err
		}
	}
}
