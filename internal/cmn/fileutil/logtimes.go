// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package fileutil

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"os"
	"sync"
	"time"
)

// timedOutput records one timestamp per line alongside the unmodified log.
// Only the index contains timing data. Failure to index must not lose output.
type timedOutput struct {
	mu      sync.Mutex
	out     bufferedLog
	file    *os.File
	index   *bufio.Writer
	path    string
	partial bool
}

type bufferedLog interface {
	Write([]byte) (int, error)
	Flush() error
	FlushIfDue() error
}

// WithLogTimes adds a best-effort line time index to regular log files.
func WithLogTimes(out bufferedLog, log *os.File) bufferedLog {
	info, err := log.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return out
	}
	t := &timedOutput{out: out, path: log.Name() + ".times"}
	if info.Size() > 0 {
		// Repeated steps may append to the same file. Never start an index mid-log.
		if _, err := os.Stat(t.path); err != nil {
			return out
		}
		r, err := os.Open(log.Name())
		if err != nil {
			return out
		}
		var last [1]byte
		_, err = r.ReadAt(last[:], info.Size()-1)
		_ = r.Close()
		if err != nil {
			return out
		}
		t.partial = last[0] != '\n'
	}
	return t
}

func (t *timedOutput) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	stamp := time.Now().UnixMicro()
	n, err := t.out.Write(p)
	if n == 0 || t.path == "" {
		return n, err
	}
	if t.index == nil {
		f, e := os.OpenFile(t.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
		if e != nil {
			t.path = ""
			return n, err
		}
		t.file = f
		t.index = bufio.NewWriter(f)
	}
	p = p[:n]
	count := bytes.Count(p, []byte{'\n'})
	if t.partial {
		count--
	}
	t.partial = p[n-1] != '\n'
	if t.partial {
		count++
	}
	var b [8]byte
	binary.LittleEndian.PutUint64(b[:], uint64(stamp))
	for range count {
		if _, e := t.index.Write(b[:]); e != nil {
			break
		}
	}
	return n, err
}

func (t *timedOutput) flush() {
	if t.index != nil {
		_ = t.index.Flush()
	}
}

func (t *timedOutput) FlushIfDue() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.flush()
	return t.out.FlushIfDue()
}

func (t *timedOutput) Flush() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.flush()
	return t.out.Flush()
}

func (t *timedOutput) Close() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.flush()
	t.path = ""
	if t.file != nil {
		return t.file.Close()
	}
	return nil
}

// LogTimes returns only aligned, offset-paged timestamps. Old and remote
// logs without an index remain readable.
func LogTimes(path string, offset, count int) *[]int64 {
	if offset < 1 || count < 1 || path == "" {
		return nil
	}
	f, err := os.Open(path + ".times")
	if err != nil {
		return nil
	}
	defer f.Close()
	b := make([]byte, 8*count)
	if _, err = f.ReadAt(b, int64(offset-1)*8); err != nil {
		return nil
	}
	times := make([]int64, count)
	for i := range times {
		times[i] = int64(binary.LittleEndian.Uint64(b[i*8:]))
	}
	return &times
}
