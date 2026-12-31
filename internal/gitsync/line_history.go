// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package gitsync

import (
	"context"
	"errors"
	"io"
	"slices"
	"strings"
	"sync"

	"github.com/go-git/go-git/v5"
	"github.com/go-git/go-git/v5/plumbing"
	"github.com/go-git/go-git/v5/plumbing/object"
	"github.com/go-git/go-git/v5/plumbing/storer"
)

// LineHistory stores each commit once, indexed by zero-based source line.
// A -1 index marks an attribution beyond the available Git history.
type LineHistory struct {
	Commits []FileChange
	Lines   []int
}

// The file panel polls. Keep only the most recently viewed revision per client.
type lineCache struct {
	sync.Mutex
	revision, path string
	blob           plumbing.Hash
	history        *LineHistory
}

// Limit historical reads too, since older revisions may be much larger.
type historyStore struct {
	storer.EncodedObjectStorer
	ctx       context.Context
	remaining int
	missing   map[plumbing.Hash]bool
}

func (s *historyStore) EncodedObject(t plumbing.ObjectType, hash plumbing.Hash) (plumbing.EncodedObject, error) {
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	if t == plumbing.CommitObject {
		if s.remaining == 0 {
			s.missing[hash] = true
			return nil, io.EOF
		}
		s.remaining--
	}
	obj, err := s.EncodedObjectStorer.EncodedObject(t, hash)
	// End go-git's parent iterator at a shallow boundary. Blame can
	// still resolve lines changed after it. Never credit the boundary
	// commit with lines for which we couldn't compare its parents.
	if t == plumbing.CommitObject && errors.Is(err, plumbing.ErrObjectNotFound) {
		s.missing[hash] = true
		return nil, io.EOF
	}
	if err == nil && obj.Type() == plumbing.BlobObject && obj.Size() > 512*1024 {
		return nil, errors.New("historical file too large")
	}
	return obj, err
}

func (c *GitClient) lineHistory(ctx context.Context, revision, name, text string) *LineHistory {
	if !plumbing.IsHash(revision) || len(text) == 0 || len(text) > 512*1024 || strings.Count(text, "\n") > 10000 {
		return nil
	}
	blob := plumbing.ComputeHash(plumbing.BlobObject, []byte(text))
	cache := &c.blameCache
	cache.Lock()
	defer cache.Unlock()
	if cache.revision == revision && cache.path == name && cache.blob == blob {
		return cache.history
	}
	if ctx.Err() != nil {
		return nil
	}
	repo, err := git.PlainOpen(c.repoPath)
	if err != nil {
		return nil
	}
	store := &historyStore{EncodedObjectStorer: repo.Storer, ctx: ctx, remaining: fileHistoryDepth, missing: make(map[plumbing.Hash]bool)}
	commit, err := object.GetCommit(store, plumbing.NewHash(revision))
	if err != nil {
		return nil
	}
	entry, err := pathEntry(commit, name)
	if err != nil || entry.Hash != blob {
		return nil
	}
	result, err := git.Blame(commit, name)
	if err != nil {
		return nil
	}
	history := &LineHistory{Lines: make([]int, len(result.Lines))}
	indexes := make(map[plumbing.Hash]int)
	for i, line := range result.Lines {
		index, ok := indexes[line.Hash]
		if !ok {
			source, err := repo.CommitObject(line.Hash)
			if err != nil {
				return nil
			}
			if slices.ContainsFunc(source.ParentHashes, func(hash plumbing.Hash) bool { return store.missing[hash] }) {
				indexes[line.Hash] = -1
				history.Lines[i] = -1
				continue
			}
			index = len(history.Commits)
			indexes[line.Hash] = index
			subject, _, _ := strings.Cut(source.Message, "\n")
			history.Commits = append(history.Commits, FileChange{Author: source.Author.Name, CommittedAt: source.Committer.When, Hash: line.Hash.String(), Subject: strings.TrimSpace(subject)})
		}
		history.Lines[i] = index
	}
	// A subsequent fetch may complete a partial result at the same HEAD.
	if len(store.missing) == 0 {
		cache.path, cache.revision, cache.blob, cache.history = name, revision, blob, history
	}
	return history
}
