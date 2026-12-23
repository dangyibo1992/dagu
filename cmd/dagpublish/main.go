// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Command dagpublish publishes the workflow YAML files of the dags/ tree
// at a pinned commit of a local Git repository into a dedicated output
// directory. It reads the repository in place and never talks to a
// remote.
package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "dagpublish:", err)
		os.Exit(1)
	}
}

func run(args []string, stdout io.Writer) error {
	opts, err := parseArgs(args)
	if errors.Is(err, flag.ErrHelp) {
		_, _ = fmt.Fprintln(stdout, "Usage: dagpublish (--repo PATH --sha SHA | --configured) --out DIR")
		return nil
	}
	if err != nil {
		return err
	}

	result, err := Publish(&Options{
		Repo: opts.repo,
		SHA:  opts.sha,
		Out:  opts.out,
	})
	if err != nil {
		return err
	}

	_, _ = fmt.Fprintf(stdout, "published %s (%d files) to %s\n", result.SHA, result.Files, result.Current)
	if result.Previous != "" && result.Previous != result.SHA {
		_, _ = fmt.Fprintf(stdout, "previous release %s retained under releases\n", result.Previous)
	}
	return nil
}

type cliOptions struct {
	repo string
	sha  string
	out  string
}

func parseArgs(args []string) (*cliOptions, error) {
	fs := flag.NewFlagSet("dagpublish", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	var opts cliOptions
	configured := fs.Bool("configured", false, "use the enabled local Git pin from Settings")
	fs.StringVar(&opts.repo, "repo", "", "path to the local Git repository, opened read-only")
	fs.StringVar(&opts.sha, "sha", "", "full pinned commit SHA to publish")
	fs.StringVar(&opts.out, "out", "", "dedicated publish output directory")
	if err := fs.Parse(args); err != nil {
		return nil, err
	}
	if fs.NArg() != 0 {
		return nil, fmt.Errorf("unexpected argument %q", fs.Arg(0))
	}
	if *configured {
		if opts.repo != "" || opts.sha != "" {
			return nil, errors.New("--configured excludes --repo and --sha")
		}
		v, ok, err := opssettings.Lookup("git")
		if err != nil || !ok {
			return nil, errors.New("Git pin unavailable")
		}
		opts.repo, opts.sha, err = opssettings.GitPin(v)
		if err != nil {
			return nil, err
		}
	}
	for _, required := range []struct {
		name  string
		value string
	}{
		{"repo", opts.repo},
		{"sha", opts.sha},
		{"out", opts.out},
	} {
		if required.value == "" {
			return nil, fmt.Errorf("--%s is required", required.name)
		}
	}
	return &opts, nil
}
