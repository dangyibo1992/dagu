// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package stepprogress

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path/filepath"
	"strconv"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
	"github.com/dagucloud/dagu/v2/internal/cmn/logpath"
)

// History holds one execution of the step. Inline retries and repeats share
// their stdout path. A new DAG-run attempt gets its own log directory.
type History struct {
	Attempt         int     `json:"attempt"`
	LatestAttempt   int     `json:"-"`
	EarliestAttempt int     `json:"earliestAttempt,omitempty"`
	Truncated       bool    `json:"truncated"`
	Phases          []Phase `json:"phases"`
	// A remote snapshot has a revision per execution and a receipt time
	// assigned by the coordinator. Gap marks a missing earlier update.
	Revision   uint64     `json:"revision,omitempty"`
	ReportedAt *time.Time `json:"reportedAt,omitempty"`
	Gap        bool       `json:"gap,omitempty"`
}

// Only the runner's log path and a server-assigned attempt number are used
// for file names. The log directory's existing retention policy applies.
func snapshotPath(stdout string, attempt int) string {
	base := filepath.Base(stdout)
	if attempt > 0 {
		base += "." + strconv.Itoa(attempt)
	}
	return filepath.Join(filepath.Dir(stdout), logpath.StepProgressDirName, base+".json")
}

// Revision is a cheap change hint for run details. Phase data is read only
// through the authorized step log route, never sent in run summaries.
func Revision(stdout string) string {
	if stdout == "" {
		return ""
	}
	info, err := fileutil.Stat(snapshotPath(stdout, 0))
	if err != nil || !info.Mode().IsRegular() {
		return ""
	}
	return fmt.Sprintf("%x-%x", info.ModTime().UnixNano(), info.Size())
}

// Read returns one attempt, or the latest for attempt zero. Missing records
// are normal for old runs and steps that never reported a phase.
func Read(stdout string, attempt int) (History, error) {
	if stdout == "" || attempt < 0 {
		return History{}, fs.ErrNotExist
	}
	latest, err := readHistory(snapshotPath(stdout, 0))
	if err != nil {
		return History{}, err
	}
	latest.LatestAttempt = latest.Attempt
	if attempt == 0 || attempt == latest.Attempt {
		return latest, nil
	}
	if attempt > latest.Attempt || attempt < latest.EarliestAttempt {
		return History{}, fs.ErrNotExist
	}
	prior, err := readHistory(snapshotPath(stdout, attempt))
	if errors.Is(err, fs.ErrNotExist) {
		// Empty attempts preceding the first report never created a file.
		prior = History{Attempt: attempt, Phases: []Phase{}}
	} else if err != nil {
		return History{}, err
	} else if prior.Attempt != attempt {
		return History{}, fs.ErrInvalid
	}
	prior.LatestAttempt = latest.Attempt
	prior.EarliestAttempt = latest.EarliestAttempt
	return prior, nil
}

func readHistory(path string) (History, error) {
	f, err := fileutil.Open(path)
	if err != nil {
		return History{}, err
	}
	defer f.Close()
	// Even with every character escaped, 200 records of 128+128+512 characters
	// and their metadata fit in 1 MiB. Bound reads of damaged records too.
	const maxBytes = 1 << 20
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return History{}, err
	}
	var h History
	if len(data) > maxBytes || json.Unmarshal(data, &h) != nil || h.Attempt < 1 ||
		h.Phases == nil || len(h.Phases) > MaxPhases {
		return History{}, fs.ErrInvalid
	}
	return h, nil
}

func writeHistory(path string, h History) error {
	if err := fileutil.MkdirAll(filepath.Dir(path), 0750); err != nil {
		return err
	}
	data, err := json.Marshal(h)
	if err != nil {
		return err
	}
	return fileutil.WriteFileAtomic(path, data, 0600)
}

// beginAttempt archives the previous snapshot before publishing the empty
// current attempt. Both files are replaced atomically. There is no directory
// scan, and a step that reports nothing throughout leaves no files.
func beginAttempt(stdout string, current History) (bool, error) {
	if current.Attempt <= 1 {
		return false, nil
	}
	path := snapshotPath(stdout, 0)
	previous, err := readHistory(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if previous.Attempt >= current.Attempt {
		return false, fs.ErrInvalid
	}
	var archiveErr error
	if len(previous.Phases) > 0 {
		archiveErr = writeHistory(snapshotPath(stdout, previous.Attempt), previous)
	}
	// Even if archiving failed, a silent retry must not inherit the last phase.
	if err := writeHistory(path, current); err != nil {
		return false, errors.Join(archiveErr, err)
	}
	if current.EarliestAttempt > 1 {
		err := fileutil.Remove(snapshotPath(stdout, current.EarliestAttempt-1))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return true, errors.Join(archiveErr, err)
		}
	}
	return true, archiveErr
}
