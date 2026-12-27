// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"gopkg.in/yaml.v3"
)

func checkImage(image string) error {
	pin, ok := strings.CutPrefix(image, "ghcr.io/"+fork+"@sha256:")
	if !ok || !digest.MatchString(pin) {
		return fmt.Errorf("expected the approved ghcr.io/%s image pinned by SHA256", fork)
	}
	return nil
}

// Check only rendered, application-only manifests. Refuse unexpected images
// rather than deciding which service or container names identify Dagu.
func checkImages(expected string, paths []string) error {
	if len(paths) == 0 {
		return errors.New("supply the rendered Compose, Kubernetes or Helm output")
	}
	for _, path := range paths {
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		n, err := inspectYAML(f, expected)
		f.Close()
		if err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
		if n == 0 {
			return fmt.Errorf("%s: missing application images", path)
		}
		fmt.Printf("%s: %d pinned images\n", path, n)
	}
	return nil
}

func inspectYAML(src io.Reader, expected string) (int, error) {
	var count int
	var visit func(any) error
	visit = func(v any) error {
		switch value := v.(type) {
		case map[string]any:
			for k, child := range value {
				switch k {
				case "image":
					if child != expected {
						return errors.New("unapproved image")
					}
				case "services":
					services, ok := child.(map[string]any)
					if !ok {
						return errors.New("invalid Compose services")
					}
					for _, s := range services {
						service, _ := s.(map[string]any)
						if service["image"] != expected || service["build"] != nil {
							return errors.New("each Compose service must use the approved image without build")
						}
						count++
					}
				case "containers", "initContainers", "ephemeralContainers":
					items, ok := child.([]any)
					if !ok {
						return errors.New("invalid container list")
					}
					for _, c := range items {
						container, _ := c.(map[string]any)
						if container["image"] != expected {
							return errors.New("each container must use the approved image")
						}
						count++
					}
				}
				if err := visit(child); err != nil {
					return err
				}
			}
		case []any:
			for _, item := range value {
				if err := visit(item); err != nil {
					return err
				}
			}
		case map[any]any:
			return errors.New("non-string YAML key")
		}
		return nil
	}
	decoder := yaml.NewDecoder(src)
	for {
		var doc map[string]any
		err := decoder.Decode(&doc)
		if errors.Is(err, io.EOF) {
			return count, nil
		}
		if err != nil {
			return 0, err
		}
		if err := visit(doc); err != nil {
			return 0, err
		}
	}
}
