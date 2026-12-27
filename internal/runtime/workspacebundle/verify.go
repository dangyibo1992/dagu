// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package workspacebundle

import (
	"context"
	"fmt"
	"os"
)

// VerifyReadOnly checks retained bytes without taking a writer lock or
// refreshing retention. Execution must still open and verify its own copy.
func (s *Store) VerifyReadOnly(ctx context.Context, digest string) error {
	if s.dir == "" || !ValidDigest(digest) {
		return ErrInvalidBundle
	}
	path, err := s.path(digest)
	if err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("expected a regular file: %w", ErrInvalidBundle)
	}
	f, _, err := openVerified(ctx, path, digest, s.limits.MaxCompressedSize)
	if err != nil {
		return err
	}
	return f.Close()
}
