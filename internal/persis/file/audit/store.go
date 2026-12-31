// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Package audit provides a file-based implementation of the audit Store interface.
package audit

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
)

const (
	// auditDirName is the audit log directory under the admin logs directory.
	auditDirName = "audit"
	// auditFileExtension is the file extension for audit log files.
	auditFileExtension = ".jsonl"
	// auditDirPermissions is the permission mode for the audit logs directory.
	auditDirPermissions = 0750
	// auditFilePermissions is the permission mode for audit log files.
	auditFilePermissions = 0640
	// dateFormat is the format used for daily log file names.
	dateFormat = "2006-01-02"
)

// Dir returns the audit log directory under adminLogsDir.
func Dir(adminLogsDir string) string {
	return filepath.Join(adminLogsDir, auditDirName)
}

// Store implements audit.Store using the local filesystem.
// Audit entries are stored as JSON lines in daily log files.
type Store struct {
	baseDir string
	masker  *audit.Masker
	mu      sync.Mutex
	cleaner *cleaner
}

var _ audit.Store = (*Store)(nil)

// Option configures a Store.
type Option func(*Store)

// WithMasker sets the masker Append runs on every entry. Without it, Append
// masks common token formats only and marks no entry masked.
func WithMasker(m *audit.Masker) Option {
	return func(s *Store) {
		s.masker = m
	}
}

// New creates a new file-based audit store.
// If retentionDays > 0, a background cleaner goroutine is started to purge
// expired audit log files. Use Close() to stop the cleaner on shutdown.
func New(baseDir string, retentionDays int, opts ...Option) (*Store, error) {
	if baseDir == "" {
		return nil, errors.New("fileaudit: baseDir cannot be empty")
	}

	// Create base directory if it doesn't exist
	if err := os.MkdirAll(baseDir, auditDirPermissions); err != nil {
		return nil, fmt.Errorf("fileaudit: failed to create directory %s: %w", baseDir, err)
	}

	s := &Store{baseDir: baseDir, masker: audit.NewMasker(nil)}
	for _, opt := range opts {
		opt(s)
	}

	if retentionDays > 0 {
		s.cleaner = newCleaner(baseDir, retentionDays, s.appendDurable)
	}

	return s, nil
}

// Close stops the background cleaner if running.
func (s *Store) Close() error {
	if s.cleaner != nil {
		s.cleaner.stop()
	}
	return nil
}

// auditFilePath returns the file path for a given date.
func (s *Store) auditFilePath(date time.Time) string {
	return filepath.Join(s.baseDir, date.Format(dateFormat)+auditFileExtension)
}

// Append masks the entry and adds it to the store. The caller's entry is
// left unchanged.
func (s *Store) Append(ctx context.Context, entry *audit.Entry) error {
	return s.append(ctx, entry, false)
}

// appendDurable is Append that returns only once the entry is on disk.
func (s *Store) appendDurable(ctx context.Context, entry *audit.Entry) error {
	return s.append(ctx, entry, true)
}

func (s *Store) append(ctx context.Context, entry *audit.Entry, durable bool) error {
	if entry == nil {
		return errors.New("fileaudit: entry cannot be nil")
	}
	masked := *entry
	masked.Timestamp = masked.Timestamp.UTC()
	masked.Details = safeDetails(&masked)
	s.masker.Mask(ctx, &masked)

	s.mu.Lock()
	defer s.mu.Unlock()

	// Determine file path based on entry timestamp
	filePath := s.auditFilePath(masked.Timestamp)

	// Marshal entry to JSON
	data, err := json.Marshal(&masked)
	if err != nil {
		return fmt.Errorf("fileaudit: failed to marshal entry: %w", err)
	}

	// Append to file
	f, err := os.OpenFile(filePath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, auditFilePermissions) //nolint:gosec // controlled path
	if err != nil {
		return fmt.Errorf("fileaudit: failed to open file %s: %w", filePath, err)
	}
	defer func() { _ = f.Close() }()

	// Write JSON line
	if _, err := f.Write(append(data, '\n')); err != nil {
		return fmt.Errorf("fileaudit: failed to write entry: %w", err)
	}
	if !durable {
		return nil
	}

	if err := fileutil.Sync(f); err != nil {
		return fmt.Errorf("fileaudit: failed to sync file %s: %w", filePath, err)
	}
	// The write may have created the file, so its directory entry is synced too.
	if err := fileutil.SyncDir(s.baseDir); err != nil {
		return fmt.Errorf("fileaudit: failed to sync directory %s: %w", s.baseDir, err)
	}
	return nil
}

// Query retrieves audit entries matching the filter.
func (s *Store) Query(ctx context.Context, filter audit.QueryFilter) (*audit.QueryResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// An omitted end includes entries written in the current clock tick.
	if filter.EndTime.IsZero() {
		filter.EndTime = time.Now().UTC().Add(time.Nanosecond)
	}
	if filter.StartTime.IsZero() {
		filter.StartTime = filter.EndTime.AddDate(0, 0, -7)
	}

	filter.Search = strings.ToLower(strings.TrimSpace(filter.Search))

	limit := filter.Limit
	if limit <= 0 {
		limit = 100
	}
	offset := max(filter.Offset, 0)
	result := &audit.QueryResult{Entries: []*audit.Entry{}}

	// Files use UTC days, even when the query specifies a local offset.
	// Iterate stored days so a wide date range cannot force unbounded opens.
	files, err := fileutil.ReadDir(s.baseDir)
	if err != nil {
		return nil, err
	}
	firstDay := filter.StartTime.UTC().Truncate(24 * time.Hour)
	// Daily file names sort chronologically. Keep at most one day's matches
	// and the requested page, counting older days without sorting them.
	for _, file := range slices.Backward(files) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		day, ok := fileDay(file.Name())
		if !ok || file.IsDir() || day.Before(firstDay) || !day.Before(filter.EndTime) {
			continue
		}
		filePath := filepath.Join(s.baseDir, file.Name())
		entries, err := s.readEntriesFromFile(ctx, filePath, filter)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue // Skip missing files
			}
			return nil, err
		}
		result.Total += len(entries)
		if offset >= len(entries) || len(result.Entries) == limit {
			offset = max(0, offset-len(entries))
			continue
		}
		// Keep append order for identical timestamps across pages.
		slices.SortStableFunc(entries, func(a, b *audit.Entry) int {
			return b.Timestamp.Compare(a.Timestamp)
		})
		entries = entries[offset:]
		offset = 0
		n := min(len(entries), limit-len(result.Entries))
		result.Entries = append(result.Entries, entries[:n]...)
	}
	// Search already sanitized each candidate before matching.
	if filter.Search == "" {
		for _, entry := range result.Entries {
			sanitizeRead(ctx, s.masker, entry)
		}
	}

	return result, nil
}

// readEntriesFromFile reads and filters entries from a single file.
func (s *Store) readEntriesFromFile(ctx context.Context, filePath string, filter audit.QueryFilter) ([]*audit.Entry, error) {
	f, err := fileutil.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()

	var entries []*audit.Entry
	scanner := bufio.NewScanner(f)
	fileutil.ConfigureScanner(scanner)
	scanner.Split(skipLongLines(fileutil.ScannerMaxTokenSize))
	lineNum := 0

	for scanner.Scan() {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		lineNum++
		entry := new(audit.Entry) // Allocate on heap to avoid pointer escaping issues
		if err := json.Unmarshal(scanner.Bytes(), entry); err != nil {
			slog.Warn("fileaudit: skipping malformed entry",
				slog.String("file", filePath),
				slog.Int("line", lineNum))
			continue
		}

		// Apply filters
		if filter.ProjectID != "" && entry.ProjectID != filter.ProjectID {
			continue
		}
		if filter.GlobalOnly && (entry.ProjectID != "" || entry.Project != "") {
			continue
		}
		if filter.Category != "" && entry.Category != filter.Category {
			continue
		}
		if filter.Action != "" && entry.Action != filter.Action {
			continue
		}
		if filter.Source != "" && entry.Source != filter.Source {
			continue
		}
		if filter.Surface != "" && entry.Surface != filter.Surface {
			continue
		}
		if filter.Result != "" && entry.Result != filter.Result {
			continue
		}
		if filter.CorrelationID != "" && entry.CorrelationID != filter.CorrelationID {
			continue
		}
		if filter.ResourceType != "" && entry.ResourceType != filter.ResourceType {
			continue
		}
		if filter.ResourceID != "" && entry.ResourceID != filter.ResourceID {
			continue
		}
		if filter.Workspace != "" && entry.Workspace != filter.Workspace {
			continue
		}
		if filter.CredentialID != "" && entry.CredentialID != filter.CredentialID {
			continue
		}
		if filter.CredentialType != "" && entry.CredentialType != filter.CredentialType {
			continue
		}
		if filter.MCPTool != "" && entry.MCPTool != filter.MCPTool {
			continue
		}
		if filter.UserID != "" && entry.UserID != filter.UserID {
			continue
		}
		if filter.IPAddress != "" && entry.IPAddress != filter.IPAddress {
			continue
		}
		if !filter.StartTime.IsZero() && entry.Timestamp.Before(filter.StartTime) {
			continue
		}
		if !filter.EndTime.IsZero() && !entry.Timestamp.Before(filter.EndTime) {
			continue
		}
		if filter.Search != "" {
			sanitizeRead(ctx, s.masker, entry)
			if !matchesSearch(entry, filter.Search) {
				continue
			}
		}

		entries = append(entries, entry)
	}

	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("fileaudit: failed to read file %s: %w", filePath, err)
	}

	return entries, nil
}

// skipLongLines splits lines as bufio.ScanLines does, except that a line of
// limit bytes or more becomes an empty token, which reads as a malformed
// entry, instead of stopping the scan. Entries keep their fields whole, so
// one oversized entry must not hide the rest of its day.
func skipLongLines(limit int) bufio.SplitFunc {
	skipping := false
	return func(data []byte, atEOF bool) (int, []byte, error) {
		if !skipping {
			advance, token, err := bufio.ScanLines(data, atEOF)
			if advance == 0 && token == nil && err == nil && len(data) >= limit {
				skipping = true
				return len(data), nil, nil
			}
			return advance, token, err
		}
		if i := bytes.IndexByte(data, '\n'); i >= 0 {
			skipping = false
			return i + 1, []byte{}, nil
		}
		if atEOF {
			skipping = false
			return len(data), []byte{}, nil
		}
		return len(data), nil, nil
	}
}
