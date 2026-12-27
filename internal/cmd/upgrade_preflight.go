// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/dagucloud/dagu/v2/internal/cmn/config"
	"github.com/dagucloud/dagu/v2/internal/upgrade/preflight"
	"github.com/spf13/cobra"
)

// Run directly under Cobra. Normal command initialization may create
// directories, credentials, indexes or a CPU profile.
func upgradePreflight() *cobra.Command {
	var format string
	var strict bool
	cmd := &cobra.Command{
		Use:          "preflight",
		Short:        "Inspect local upgrade risks without changing the installation",
		Long:         "Inspect local component records, configuration, store key access and run history. No service is contacted. Exit 2 means blocked. With --strict, exit 3 means manual version checks remain.",
		Example:      "  dagu upgrade preflight --dagu-home /srv/dagu --format json",
		Args:         cobra.NoArgs,
		SilenceUsage: true,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if format != "text" && format != "json" {
				return errors.New("--format must be text or json")
			}
			if contextFlag := cmd.Flags().Lookup("context"); contextFlag != nil && contextFlag.Changed {
				return errors.New("upgrade preflight reads a local installation and cannot use --context")
			}
			cfg, _, err := loadCommandConfig(cmd, nil, config.WithService(config.ServiceNone))
			if err != nil {
				cfg = nil
			}
			report := preflight.Check(cmd.Context(), cfg)
			if format == "json" {
				err = json.NewEncoder(cmd.OutOrStdout()).Encode(report)
			} else {
				_, err = io.WriteString(cmd.OutOrStdout(), preflightText(report))
			}
			if err != nil {
				return err
			}
			// All findings are already in the requested output format.
			cmd.SilenceErrors = true
			switch {
			case report.Result == "blocked":
				return &exitStatusError{code: 2, err: errors.New("upgrade preflight blocked")}
			case strict && report.Result == "review":
				return &exitStatusError{code: 3, err: errors.New("component versions need confirmation")}
			}
			return nil
		},
	}
	registerFlag(cmd, configFlag)
	registerFlag(cmd, daguHomeFlag)
	cmd.Flags().StringVar(&format, "format", "text", "Output format (text or json)")
	cmd.Flags().BoolVar(&strict, "strict", false, "Also fail when component versions need confirmation")
	return cmd
}

func preflightText(report preflight.Report) string {
	var out strings.Builder
	fmt.Fprintf(&out, "Upgrade preflight  %s\nConfiguration  %s\nStore key  %s\nRuns  %d  Waiting  %d\n", report.Result, report.Config, report.Key, report.Runs, report.Waiting)
	for _, c := range report.Components {
		fmt.Fprintf(&out, "%-12s %-10s %-22s %q\n", c.Role, c.State, c.Version, c.ID)
	}
	for _, f := range report.Findings {
		out.WriteString(f.Code)
		if f.Project != "" {
			fmt.Fprintf(&out, " project=%q", f.Project)
		}
		if f.RunID != "" {
			fmt.Fprintf(&out, " dag=%q run=%q attempt=%q", f.DAG, f.RunID, f.AttemptID)
		}
		fmt.Fprintf(&out, "  %s\n", f.Action)
	}
	out.WriteString("Confirm unknown versions and check recorded versions against the deployed artifacts.\n")
	return out.String()
}
