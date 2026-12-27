// SPDX-License-Identifier: GPL-3.0-or-later
package providers

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dagucloud/dagu/v2/internal/opssettings"
	secretref "github.com/dagucloud/dagu/v2/internal/secret/ref"
	"github.com/stretchr/testify/require"
)

func TestCustomReload(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("K", 48)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	r := customResolver{}
	v := opssettings.Item{Kind: "custom", Enabled: true, Fields: map[string]string{"name": "foo"}, Secrets: map[string]string{}}
	ref := secretref.Ref{Key: "foo"}
	for i, val := range []string{"first", "second"} {
		v.Secrets["value"] = val
		_, err := opssettings.Commit(int64(i), "admin", "save", v)
		require.NoError(t, err)
		result, err := r.Resolve(t.Context(), ref)
		require.NoError(t, err)
		require.Equal(t, val, result)
	}
	v.Enabled = false
	_, err := opssettings.Commit(2, "admin", "save", v)
	require.NoError(t, err)
	_, err = r.Resolve(t.Context(), ref)
	require.Error(t, err)
}

func TestManagedCloudToolsOverride(t *testing.T) {
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	require.NoError(t, os.WriteFile(key, []byte(strings.Repeat("K", 48)), 0600))
	t.Setenv("DAGU_OPS_DIR", dir)
	t.Setenv("DAGU_OPS_KEY_FILE", key)
	r, _ := cloudtoolsTestServer(t, func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "Bearer stored" {
			w.WriteHeader(403)
			return
		}
		_, _ = w.Write([]byte(`{"results":[{"name":"prod","credentials":{"ak":"sample"}}]}`))
	})
	v := opssettings.Item{Kind: "cloudtools", Enabled: true, Fields: map[string]string{"url": os.Getenv(cloudtoolsURLEnv)}, Secrets: map[string]string{"token": "stored"}}
	t.Setenv(cloudtoolsURLEnv, "")
	_, err := opssettings.Commit(0, "admin", "save", v)
	require.NoError(t, err)
	got, err := r.Resolve(t.Context(), cloudtoolsRef(map[string]string{"field": "ak"}))
	require.NoError(t, err)
	require.Equal(t, "sample", got)
}
