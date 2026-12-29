// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package schema

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/stretchr/testify/require"
)

func TestDAGSchemaCardNotifications(t *testing.T) {
	t.Parallel()
	resolved := mustResolveDAGSchema(t)
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "examples", "feishu-conditional.yaml"))
	require.NoError(t, err)
	src := string(data)
	const condition = "when_output: report.notify_send"
	for _, tc := range []struct {
		name  string
		yaml  string
		valid bool
	}{
		{"conditional", src, true},
		{"unconditional", strings.Replace(src, condition, "", 1), true},
		{"waiting", strings.Replace(src, "succeeded", "waiting", 1), false},
		{"failed", strings.Replace(src, "succeeded", "failed", 1), false},
		{"nonPublic", strings.Replace(src, "report.notify_send", "report.other", 1), false},
		{"missingID", strings.Replace(src, "report.notify_send", "notify_send", 1), false},
		{"blank", strings.Replace(src, "report.notify_send", "''", 1), false},
		{"null", strings.Replace(src, "report.notify_send", "null", 1), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			schemaErr := resolved.Validate(mustParseYAMLDocument(t, tc.yaml))
			_, specErr := spec.LoadYAML(t.Context(), []byte(tc.yaml))
			if tc.valid {
				require.NoError(t, specErr)
				require.NoError(t, schemaErr)
			} else {
				require.Error(t, specErr)
				require.Error(t, schemaErr)
			}
		})
	}
}

func TestDAGSchemaOutputs(t *testing.T) {
	t.Parallel()
	const steps = "steps:\n  - id: a\n    run: echo ok\n"
	resolved := mustResolveDAGSchema(t)
	for _, outputs := range []string{
		"  summary: ${a.outputs.summary}",
		"  summary: ${steps.a.outputs.summary}",
	} {
		require.NoError(t, resolved.Validate(mustParseYAMLDocument(t, "outputs:\n"+outputs+"\n"+steps)), outputs)
	}
	for _, outputs := range []string{
		"  1bad: ${a.outputs.summary}",
		"  summary: literal",
		"  summary: 'x ${a.outputs.summary}'",
		"  summary: ${a.outputs.s.t}",
	} {
		require.Error(t, resolved.Validate(mustParseYAMLDocument(t, "outputs:\n"+outputs+"\n"+steps)), outputs)
	}
}

func TestDAGSchemaStepProgress(t *testing.T) {
	t.Parallel()
	resolved := mustResolveDAGSchema(t)
	const step = "steps:\n  - run: echo ok\n    progress: "
	for _, value := range []string{"true", "false"} {
		require.NoError(t, resolved.Validate(mustParseYAMLDocument(t, step+value)), value)
	}
	for _, value := range []string{"null", "'true'", "1", "{enabled: true}"} {
		require.Error(t, resolved.Validate(mustParseYAMLDocument(t, step+value)), value)
	}
	body := mustResolveDAGSchemaDefinition(t, "foreachBodyStep")
	require.NoError(t, body.Validate(mustParseYAMLDocument(t, "run: echo ok\nprogress: false\n")))
	require.Error(t, body.Validate(mustParseYAMLDocument(t, "run: echo ok\nprogress: true\n")))
}

func TestDAGSchemaStepProgressExamples(t *testing.T) {
	t.Parallel()
	resolved := mustResolveDAGSchema(t)
	for _, name := range []string{"shell", "python", "parallel", "kubernetes"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile(filepath.Join("..", "..", "..", "examples", "step-progress", name+".yaml"))
			require.NoError(t, err)
			doc := mustParseYAMLDocument(t, string(data))
			require.NotContains(t, doc, "name", "an entrypoint takes its name from the file")
			require.NoError(t, resolved.Validate(doc))
			dag, err := spec.LoadYAML(t.Context(), data)
			require.NoError(t, err)
			require.Len(t, dag.Steps, 1)
			require.True(t, dag.Steps[0].Progress)
		})
	}
}

func TestDAGSchemaStepOutputDisplay(t *testing.T) {
	t.Parallel()
	resolved := mustResolveDAGSchema(t)
	for _, tc := range []struct {
		name        string
		declaration string
		valid       bool
	}{
		{"default string", "{name: job_url, display: link}", true},
		{"explicit string", "{name: job_url, type: string, display: link}", true},
		{"without hint", "{name: job_url}", true},
		{"string without hint", "{name: job_url, type: string}", true},
		{"json without hint", "{name: result, type: json}", true},
		{"path without hint", "{name: artifact, path: artifact.txt}", true},
		{"json with hint", "{name: result, type: json, display: link}", false},
		{"path with hint", "{name: artifact, path: artifact.txt, display: link}", false},
		{"type and path", "{name: artifact, type: string, path: artifact.txt}", false},
		{"unsupported hint", "{name: job_url, display: image}", false},
		{"empty hint", "{name: job_url, display: ''}", false},
		{"null hint", "{name: job_url, display: null}", false},
		{"non-string hint", "{name: job_url, display: true}", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			doc := mustParseYAMLDocument(t, "steps:\n  - id: submit\n    run: echo ok\n    outputs:\n      - "+tc.declaration+"\n")
			err := resolved.Validate(doc)
			if tc.valid {
				require.NoError(t, err)
			} else {
				require.Error(t, err)
			}
		})
	}
}
