// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package resource

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"io"
	"math"
	"os"
	"path/filepath"
	"time"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"github.com/dagucloud/dagu/v2/internal/cmn/logger/tag"
	"github.com/gofrs/flock"
)

// Archive is the persistence boundary. Implementations replay in chronological
// order, accept ordered batches, and own any connections until Close.
type Archive interface {
	Open(context.Context, time.Time, func(Reading)) error
	Append(context.Context, []Reading) error
	Prune(context.Context, time.Time) error
	Close() error
}

type localArchive struct {
	dir  string
	lock *flock.Flock
}

const shardLayout = "2006010215.bin"
const recordSize = 44 // Unix seconds, four float64s, CRC32. All little-endian.

func NewLocalArchive(root string) Archive {
	return &localArchive{dir: filepath.Join(root, "monitoring", "resources", "v1")}
}

func (a *localArchive) Open(ctx context.Context, cutoff time.Time, restore func(Reading)) error {
	if err := os.MkdirAll(a.dir, 0700); err != nil {
		return err
	}
	a.lock = flock.New(filepath.Join(a.dir, "writer.lock"))
	ok, err := a.lock.TryLock()
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("resource history already in use: %s", a.dir)
	}
	entries, err := os.ReadDir(a.dir)
	if err != nil {
		_ = a.Close()
		return err
	}
	now := time.Now().Unix()
	for _, entry := range entries {
		hour, err := time.Parse(shardLayout, entry.Name())
		if err != nil || !entry.Type().IsRegular() || !hour.Add(time.Hour).After(cutoff) || hour.Unix() > now {
			continue
		}
		path := filepath.Join(a.dir, entry.Name())
		if err := a.replay(path, hour.Unix(), cutoff.Unix(), now, restore); err != nil {
			logger.Warn(ctx, "Skipping unreadable resource history", tag.File(path), tag.Error(err))
		}
	}
	return nil
}

func (a *localArchive) replay(path string, hour, cutoff, now int64, restore func(Reading)) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	var buf [recordSize]byte
	// Ignore a partial trailing record. Append repairs it before writing.
	reader := bufio.NewReader(f)
	for {
		if _, err := io.ReadFull(reader, buf[:]); err != nil {
			if err == io.EOF || err == io.ErrUnexpectedEOF {
				return nil
			}
			return err
		}
		if crc32.ChecksumIEEE(buf[:40]) != binary.LittleEndian.Uint32(buf[40:]) {
			continue
		}
		ts := int64(binary.LittleEndian.Uint64(buf[:8]))
		if ts < cutoff || ts > now || ts < hour || ts >= hour+3600 {
			continue
		}
		var values [4]float64
		for j := range values {
			values[j] = math.Float64frombits(binary.LittleEndian.Uint64(buf[8+j*8:]))
		}
		restore(Reading{ts, values[0], values[1], values[2], values[3]})
	}
}

func (a *localArchive) Append(_ context.Context, batch []Reading) error {
	for len(batch) > 0 {
		shard := time.Unix(batch[0].Timestamp, 0).UTC().Format(shardLayout)
		n := 0
		for n < len(batch) && batch[n].Timestamp/3600 == batch[0].Timestamp/3600 {
			n++
		}
		if err := a.appendShard(filepath.Join(a.dir, shard), batch[:n]); err != nil {
			return err
		}
		batch = batch[n:]
	}
	return nil
}

func (a *localArchive) appendShard(path string, batch []Reading) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	end := info.Size() / recordSize * recordSize
	if end != info.Size() {
		if err := f.Truncate(end); err != nil {
			return err
		}
	}
	// A retry or a quick restart may replace the latest second.
	var raw [8]byte
	for end > 0 {
		if _, err := f.ReadAt(raw[:], end-recordSize); err != nil {
			return err
		}
		if int64(binary.LittleEndian.Uint64(raw[:])) < batch[0].Timestamp {
			break
		}
		end -= recordSize
	}
	data := make([]byte, len(batch)*recordSize)
	for i, p := range batch {
		b := data[i*recordSize:]
		binary.LittleEndian.PutUint64(b, uint64(p.Timestamp))
		for j, v := range p.values() {
			binary.LittleEndian.PutUint64(b[8+j*8:], math.Float64bits(v))
		}
		binary.LittleEndian.PutUint32(b[40:], crc32.ChecksumIEEE(b[:40]))
	}
	if _, err := f.WriteAt(data, end); err != nil {
		return err
	}
	if end+int64(len(data)) < info.Size() {
		if err := f.Truncate(end + int64(len(data))); err != nil {
			return err
		}
	}
	return f.Sync()
}

func (a *localArchive) Prune(_ context.Context, cutoff time.Time) error {
	entries, err := os.ReadDir(a.dir)
	if err != nil {
		return err
	}
	for _, e := range entries {
		hour, err := time.Parse(shardLayout, e.Name())
		if err != nil || !e.Type().IsRegular() || hour.Add(time.Hour).After(cutoff) {
			continue
		}
		if err := os.Remove(filepath.Join(a.dir, e.Name())); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}
func (a *localArchive) Close() error { return a.lock.Unlock() }
