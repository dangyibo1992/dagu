// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package ir

import (
	"fmt"
	"strings"
)

// CardNotification customizes an existing subscription. It cannot create one.
type CardNotification struct {
	Channel    string       `yaml:"channel" json:"channel"`
	Event      string       `yaml:"event" json:"event"`
	WhenOutput string       `yaml:"when_output,omitempty" json:"whenOutput,omitempty"`
	Template   CardTemplate `yaml:"template" json:"template"`
}

type CardTemplate struct {
	Title  string      `yaml:"title" json:"title"`
	Color  string      `yaml:"color" json:"color"`
	Fields []CardField `yaml:"fields" json:"fields"`
	Note   string      `yaml:"note" json:"note"`
	Button string      `yaml:"button" json:"button"`
}

type CardField struct {
	Label  string `yaml:"label" json:"label"`
	Value  string `yaml:"value" json:"value"`
	Output string `yaml:"output" json:"output"`
}

func (d *DAG) ValidateCards() error {
	seen := map[[2]string]bool{}
	for _, rule := range d.Notifications {
		t := rule.Template
		key := [2]string{rule.Channel, rule.Event}
		if rule.Channel == "" || seen[key] || (rule.Event != "waiting" && rule.Event != "failed" && rule.Event != "succeeded") {
			return fmt.Errorf("notifications: expected a unique channel and waiting, failed or succeeded event")
		}
		if rule.WhenOutput != "" {
			id, name, _ := strings.Cut(rule.WhenOutput, ".")
			if rule.Event != "succeeded" || id == "" || !strings.HasPrefix(name, "notify_") || declaredOutput(d, DAGOutput{Step: id, Output: name}) == nil {
				return fmt.Errorf("notifications: when_output requires a declared step.notify_* output on succeeded")
			}
		}
		seen[key] = true
		if t.Title == "" || len(t.Title) > 180 || len(t.Note) > 512 || len(t.Button) > 90 || len(t.Fields) > 12 || (t.Color != "orange" && t.Color != "red" && t.Color != "blue") {
			return fmt.Errorf("notifications: invalid card title, color, note, button or field count")
		}
		for _, f := range t.Fields {
			if f.Label == "" || len(f.Label) > 90 || len(f.Value) > 384 || (f.Value == "") == (f.Output == "") {
				return fmt.Errorf("notifications: each field needs a label and exactly one value or output")
			}
			if f.Output != "" {
				id, name, _ := strings.Cut(f.Output, ".")
				if id == "" || !strings.HasPrefix(name, "notify_") || declaredOutput(d, DAGOutput{Step: id, Output: name}) == nil {
					return fmt.Errorf("notifications: expected declared step.notify_* output, got %q", f.Output)
				}
			}
		}
	}
	return nil
}
