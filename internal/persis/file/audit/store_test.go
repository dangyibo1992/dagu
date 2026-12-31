// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package audit

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStore_New(t *testing.T) {
	t.Run("ValidDir", func(t *testing.T) {
		store, err := New(t.TempDir(), 0)
		require.NoError(t, err)
		assert.NotNil(t, store)
	})

	t.Run("EmptyDir", func(t *testing.T) {
		_, err := New("", 0)
		assert.Error(t, err)
	})
}

func TestStore_Append(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	entry := audit.NewEntry(audit.CategoryUser, "login", "user-123", "testuser").
		WithIPAddress("192.168.1.1")

	err = store.Append(context.Background(), entry)
	require.NoError(t, err)
}

func TestStore_AppendNilEntry(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	err = store.Append(context.Background(), nil)
	assert.Error(t, err)
}

func TestStore_Query(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	// Add entries
	for range 5 {
		entry := audit.NewEntry(audit.CategoryUser, "login", "user-123", "testuser")
		err = store.Append(context.Background(), entry)
		require.NoError(t, err)
	}

	result, err := store.Query(context.Background(), audit.QueryFilter{})
	require.NoError(t, err)
	assert.Equal(t, 5, result.Total)
	assert.Len(t, result.Entries, 5)
}

func TestStore_QueryWithCategory(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	// Add mixed entries
	err = store.Append(context.Background(), audit.NewEntry(audit.CategoryUser, "login", "u1", "user1"))
	require.NoError(t, err)
	err = store.Append(context.Background(), audit.NewEntry(audit.CategoryTerminal, "command", "u1", "user1"))
	require.NoError(t, err)
	err = store.Append(context.Background(), audit.NewEntry(audit.CategoryUser, "logout", "u1", "user1"))
	require.NoError(t, err)

	result, err := store.Query(context.Background(), audit.QueryFilter{Category: audit.CategoryUser})
	require.NoError(t, err)
	assert.Equal(t, 2, result.Total)
}

func TestStore_QueryWithStructuredMCPFields(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	mcpEntry := audit.NewEntry(audit.CategoryMCP, "mcp.tool_call.denied", "apikey:key-1", "apikey:deploy").
		WithIPAddress("203.0.113.10")
	mcpEntry.Source = "mcp"
	mcpEntry.Surface = "mcp"
	mcpEntry.Result = "denied"
	mcpEntry.CorrelationID = "corr-1"
	mcpEntry.Workspace = "default"
	mcpEntry.CredentialID = "key-1"
	mcpEntry.CredentialType = "api_key"
	mcpEntry.ResourceType = "dag"
	mcpEntry.ResourceID = "deploy-prod"
	mcpEntry.MCPTool = "dagu_execute"

	restEntry := audit.NewEntry(audit.CategoryDAG, "dag_execute", "user-1", "alice")
	restEntry.Source = "rest"
	restEntry.Surface = "rest_api"
	restEntry.Result = "succeeded"

	require.NoError(t, store.Append(context.Background(), mcpEntry))
	require.NoError(t, store.Append(context.Background(), restEntry))

	result, err := store.Query(context.Background(), audit.QueryFilter{
		Source:        "mcp",
		Surface:       "mcp",
		Result:        "denied",
		Action:        "mcp.tool_call.denied",
		Workspace:     "default",
		CredentialID:  "key-1",
		CorrelationID: "corr-1",
		ResourceType:  "dag",
		ResourceID:    "deploy-prod",
		MCPTool:       "dagu_execute",
		IPAddress:     "203.0.113.10",
	})
	require.NoError(t, err)
	require.Equal(t, 1, result.Total)
	assert.Equal(t, "mcp.tool_call.denied", result.Entries[0].Action)
}

func TestStore_QueryWithPagination(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	// Add entries
	for range 10 {
		entry := audit.NewEntry(audit.CategoryUser, "login", "user-123", "testuser")
		err = store.Append(context.Background(), entry)
		require.NoError(t, err)
	}

	result, err := store.Query(context.Background(), audit.QueryFilter{Limit: 3, Offset: 2})
	require.NoError(t, err)
	assert.Equal(t, 10, result.Total)
	assert.Len(t, result.Entries, 3)
}

func TestStore_ProjectSearch(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)
	now := time.Now().UTC()
	for _, item := range []struct{ projectID, project, action, actor, resource, details string }{
		{"p", "team", "DEPLOY", "user", "", ""},
		{"P", "team", "deploy", "user", "", ""},
		{"p", "team", "edit", "DeployBot", "", ""},
		{"p", "team", "edit", "user", "daily-deploy", ""},
		{"p", "team", "edit", "user", "", `{"dag_name":"Deploy-DAG"}`},
		{"p", "team", "edit", "user", "", `{"params":"deploy"}`},
		{"", "team", "deploy", "user", "", ""},
		{"", "", "deploy", "user", "", ""},
	} {
		e := audit.NewEntry(audit.CategoryDAG, item.action, "actor-id", item.actor)
		e.Timestamp, e.ProjectID, e.Project = now, item.projectID, item.project
		e.ResourceID, e.Details = item.resource, item.details
		require.NoError(t, store.Append(t.Context(), e))
	}

	filter := audit.QueryFilter{ProjectID: "p", Search: " DePlOy ", Offset: 1, Limit: 1}
	page, err := store.Query(t.Context(), filter)
	require.NoError(t, err)
	require.Equal(t, 4, page.Total)
	require.Len(t, page.Entries, 1)
	assert.Equal(t, "DeployBot", page.Entries[0].Username)
	filter.Offset++
	page, err = store.Query(t.Context(), filter)
	require.NoError(t, err)
	require.Len(t, page.Entries, 1)
	assert.Equal(t, "daily-deploy", page.Entries[0].ResourceID)

	global, err := store.Query(t.Context(), audit.QueryFilter{GlobalOnly: true, Search: "ACTOR-ID"})
	require.NoError(t, err)
	require.Equal(t, 1, global.Total)
	assert.Empty(t, global.Entries[0].Project)
}

func TestStore_QueryWithTimeRange(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	now := time.Now().UTC()
	err = store.Append(context.Background(), audit.NewEntry(audit.CategoryUser, "login", "u1", "user1"))
	require.NoError(t, err)

	result, err := store.Query(context.Background(), audit.QueryFilter{
		StartTime: now.Add(-1 * time.Hour),
		EndTime:   now.Add(1 * time.Hour),
	})
	require.NoError(t, err)
	assert.GreaterOrEqual(t, result.Total, 1)
}

func TestStore_QueryUsesUTCDays(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)
	start := time.Date(2025, 1, 1, 1, 0, 0, 0, time.FixedZone("UTC+8", 8*60*60))
	for i := range 2 {
		entry := audit.NewEntry(audit.CategoryUser, "login", "u", "alice")
		entry.Timestamp = start.Add(time.Duration(i) * time.Hour).UTC()
		require.NoError(t, store.Append(t.Context(), entry))
	}
	page, err := store.Query(t.Context(), audit.QueryFilter{StartTime: start, EndTime: start.Add(time.Hour)})
	require.NoError(t, err)
	require.Equal(t, 1, page.Total)
	assert.True(t, start.Equal(page.Entries[0].Timestamp))
}

func TestStore_PageAcrossDays(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)
	start := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, hours := range []int{24, 96, 25, 48, 0, 50} {
		entry := audit.NewEntry(audit.CategoryUser, "login", "u", "alice")
		entry.Timestamp = start.Add(time.Duration(hours) * time.Hour)
		require.NoError(t, store.Append(t.Context(), entry))
	}
	page, err := store.Query(t.Context(), audit.QueryFilter{
		StartTime: start, EndTime: start.AddDate(0, 0, 5), Offset: 2, Limit: 2,
	})
	require.NoError(t, err)
	require.Equal(t, 6, page.Total)
	require.Len(t, page.Entries, 2)
	assert.Equal(t, start.Add(48*time.Hour), page.Entries[0].Timestamp)
	assert.Equal(t, start.Add(25*time.Hour), page.Entries[1].Timestamp)
}

func TestStore_QueryOffsetBeyondTotal(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)

	err = store.Append(context.Background(), audit.NewEntry(audit.CategoryUser, "login", "u1", "user1"))
	require.NoError(t, err)

	result, err := store.Query(context.Background(), audit.QueryFilter{Offset: 100})
	require.NoError(t, err)
	assert.Equal(t, 1, result.Total)
	assert.Len(t, result.Entries, 0)
}

// staticSecrets is a SecretSource with fixed values.
type staticSecrets []string

func (s staticSecrets) CurrentValues(context.Context) ([]string, error) { return s, nil }
func (staticSecrets) Revision() uint64                                  { return 0 }

// The file holds the masked entry, whole and marked, and the caller's entry
// is left as it was.
func TestStore_AppendMasksTheEntryOnDisk(t *testing.T) {
	dir := t.TempDir()
	store, err := New(dir, 0, WithMasker(audit.NewMasker(staticSecrets{"s3cr3t"})))
	require.NoError(t, err)
	name := "s3cr3t-" + strings.Repeat("x", 300)
	entry := audit.NewEntry(audit.CategoryDAG, "dag_execute", "user-1", "alice").
		WithDetails(`{"dag_name":"` + name + `"}`)

	require.NoError(t, store.Append(context.Background(), entry))

	assert.Contains(t, entry.Details, "s3cr3t")
	assert.False(t, entry.Masked)
	data, err := os.ReadFile(store.auditFilePath(entry.Timestamp))
	require.NoError(t, err)
	var stored audit.Entry
	require.NoError(t, json.Unmarshal(data, &stored))
	assert.True(t, stored.Masked)
	assert.Equal(t, `{"dag_name":"*******-`+strings.Repeat("x", 300)+`"}`, stored.Details)
}

func TestStore_UnsafeDetails(t *testing.T) {
	for _, tc := range []struct {
		category    audit.Category
		input, want string
	}{
		{audit.CategoryTerminal, `{"connection_id":"c1","command":"echo private","reason":"private","name":"private"}`, `{"connection_id":"c1"}`},
		{audit.CategoryDAG, `{"dag_name":"nightly","params":"private","body":{"val":"private"},"rawInput":["private"],"inputs":"private","token":"private","other":"private","name":{"value":"private"}}`, `{"dag_name":"nightly"}`},
		{audit.CategoryDAG, "invalid private", ""},
	} {
		store, err := New(t.TempDir(), 0)
		require.NoError(t, err)
		entry := audit.NewEntry(tc.category, "action", "u", "actor").WithDetails(tc.input)
		require.NoError(t, store.Append(t.Context(), entry))
		path := store.auditFilePath(entry.Timestamp)
		data, err := fileutil.ReadFile(path)
		require.NoError(t, err)
		assert.NotContains(t, string(data), "private")

		// Legacy records can contain sensitive fields even when marked masked.
		entry.Masked = true
		data, err = json.Marshal(entry)
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(path, append(data, '\n'), auditFilePermissions))
		page, err := store.Query(t.Context(), audit.QueryFilter{})
		require.NoError(t, err)
		require.Len(t, page.Entries, 1)
		assert.Equal(t, tc.want, page.Entries[0].Details)
		chunk, err := NewFeed(store.baseDir).Read(t.Context(), audit.FeedQuery{Now: entry.Timestamp, Limit: 2})
		require.NoError(t, err)
		require.Len(t, chunk.Entries, 1)
		assert.Equal(t, tc.want, chunk.Entries[0].Details)
		assert.Equal(t, int64(len(data)+1), chunk.Bytes)
	}
}

func TestStore_MaskLegacyEntries(t *testing.T) {
	store, err := New(t.TempDir(), 0, WithMasker(audit.NewMasker(staticSecrets{"unregistered-before"})))
	require.NoError(t, err)
	entry := audit.NewEntry(audit.CategoryDAG, "update", "user", "unregistered-before")
	entry.Details = `{"dag_name":"unregistered-before","params":"opaque-credential"}`
	data, err := json.Marshal(entry)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(store.auditFilePath(entry.Timestamp), append(data, '\n'), auditFilePermissions))
	page, err := store.Query(t.Context(), audit.QueryFilter{})
	require.NoError(t, err)
	require.Len(t, page.Entries, 1)
	assert.False(t, page.Entries[0].Masked)
	assert.Equal(t, "*******", page.Entries[0].Username)
	assert.JSONEq(t, `{"dag_name":"*******"}`, page.Entries[0].Details)
	for _, term := range []string{"unregistered-before", "opaque-credential"} {
		result, err := store.Query(t.Context(), audit.QueryFilter{Search: term})
		require.NoError(t, err)
		assert.Zero(t, result.Total)
	}
}

// The cleaner records its run through the store, so its entry is masked too.
func TestStore_CleanupEntryIsMasked(t *testing.T) {
	dir := t.TempDir()
	store, err := New(dir, 0, WithMasker(audit.NewMasker(staticSecrets{})))
	require.NoError(t, err)
	createTestFile(t, dir, time.Now().UTC().AddDate(0, 0, -30).Format(dateFormat)+auditFileExtension)
	c := &cleaner{baseDir: dir, retentionDays: 7, appendFn: store.appendDurable, stopCh: make(chan struct{})}

	c.purgeExpiredFiles()

	result, err := store.Query(context.Background(), audit.QueryFilter{Action: "audit_cleanup"})
	require.NoError(t, err)
	require.Len(t, result.Entries, 1)
	assert.True(t, result.Entries[0].Masked)
}

// Entries keep their fields whole, so a line can outgrow the reader's buffer;
// it is skipped like a malformed line and the entries around it still read.
func TestStore_QuerySkipsOversizedLines(t *testing.T) {
	store, err := New(t.TempDir(), 0)
	require.NoError(t, err)
	ctx := context.Background()
	require.NoError(t, store.Append(ctx, audit.NewEntry(audit.CategoryUser, "before", "u", "alice")))
	require.NoError(t, store.Append(ctx, audit.NewEntry(audit.CategoryUser, "login_failed", "",
		strings.Repeat("<", fileutil.ScannerMaxTokenSize/6+1))))
	require.NoError(t, store.Append(ctx, audit.NewEntry(audit.CategoryUser, "after", "u", "alice")))

	result, err := store.Query(ctx, audit.QueryFilter{})
	require.NoError(t, err)
	actions := make([]string, 0, len(result.Entries))
	for _, e := range result.Entries {
		actions = append(actions, e.Action)
	}
	assert.ElementsMatch(t, []string{"before", "after"}, actions)
}

func TestLocalUserAuditGrantFields(t *testing.T) {
	entry := &audit.Entry{Category: audit.CategoryUser, Action: "user_create", Details: `{
 "target_username":"alice","custom_role_id":"custom-ops","password":"unsafe",
 "project_grants":[{"project":"infra","role":"operator","token":"unsafe"}],
 "workspace_access":{"all":false,"unknown":"unsafe","grants":[{"workspace":"prod","role":"viewer","password":"unsafe"}]}
 }`}
	require.JSONEq(t, `{"target_username":"alice","custom_role_id":"custom-ops",
 "project_grants":[{"project":"infra","role":"operator"}],
 "workspace_access":{"all":false,"grants":[{"workspace":"prod","role":"viewer"}]}}`, safeDetails(entry))
	entry.Details = `{"target_username":"alice","workspace_access":"unsafe","project_grants":{"token":"unsafe"}}`
	require.JSONEq(t, `{"target_username":"alice"}`, safeDetails(entry))
}
