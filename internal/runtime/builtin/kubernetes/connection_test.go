// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package kubernetes

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dagucloud/dagu/v2/internal/connection"
	"github.com/dagucloud/dagu/v2/internal/runtime"
	"github.com/dagucloud/dagu/v2/internal/spec"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	batchv1 "k8s.io/api/batch/v1"
	"k8s.io/client-go/kubernetes/scheme"
)

type namedSource struct {
	runtime.Connections
	credential *connection.KubernetesCredential
}

func (s namedSource) Kubernetes(_ context.Context, name string) (*connection.KubernetesCredential, error) {
	if name != "build-cluster" {
		return nil, fmt.Errorf("unknown Kubernetes connection")
	}
	return s.credential, nil
}

func TestKubernetesNamedConnection(t *testing.T) {
	var created, deleted atomic.Int32
	const pod = `{"metadata":{"name":"build-pod"},"status":{"phase":"Succeeded","containerStatuses":[{"name":"step","state":{"terminated":{"exitCode":0}}}]}}`
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "Bearer identity-only", r.Header.Get("Authorization"))
		assert.Contains(t, r.URL.Path, "/namespaces/build/")
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == "POST" && strings.HasSuffix(r.URL.Path, "/jobs"):
			created.Add(1)
			data, _ := io.ReadAll(r.Body)
			assert.NotContains(t, string(data), "identity-only")
			var job batchv1.Job
			_, _, err := scheme.Codecs.UniversalDeserializer().Decode(data, nil, &job)
			if assert.NoError(t, err) && assert.Len(t, job.Spec.Template.Spec.Containers, 1) {
				assert.Equal(t, []string{"/bin/echo", "connected"}, job.Spec.Template.Spec.Containers[0].Command)
				assert.Equal(t, "workload", job.Spec.Template.Spec.ServiceAccountName)
			}
			fmt.Fprint(w, `{"metadata":{"name":"build-job"}}`)
		case r.Method == "DELETE" && strings.HasSuffix(r.URL.Path, "/jobs/build-job"):
			deleted.Add(1)
			fmt.Fprint(w, `{"status":"Success"}`)
		case strings.HasSuffix(r.URL.Path, "/jobs/build-job"):
			fmt.Fprint(w, `{"status":{"conditions":[{"type":"Complete","status":"True"}]}}`)
		case strings.HasSuffix(r.URL.Path, "/pods"):
			fmt.Fprintf(w, `{"items":[%s]}`, pod)
		case strings.HasSuffix(r.URL.Path, "/pods/build-pod"):
			fmt.Fprint(w, pod)
		case strings.HasSuffix(r.URL.Path, "/pods/build-pod/log"):
			w.Header().Set("Content-Type", "text/plain")
			fmt.Fprintln(w, "connected identity-only")
		default:
			t.Errorf("unexpected request: %s", r.URL)
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	ca := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
	k := &connection.KubernetesCredential{Mode: "kubeconfig", Server: srv.URL, CA: ca, DefaultNamespace: "build", Token: "identity-only"}
	for _, action := range []string{"k8s.run", "kubernetes.run"} {
		dag, err := spec.LoadYAML(t.Context(), []byte(fmt.Sprintf(`steps:
  - name: verify-cluster
    action: %s
    with:
      connection: build-cluster
      image: alpine:3.22
      command: /bin/echo connected
      service_account: workload
      cleanup_policy: delete
`, action)))
		require.NoError(t, err)
		require.Len(t, dag.Connections, 1)
		require.Equal(t, []string{connection.KubernetesConsumer}, dag.Connections[0].Consumers)
		step := dag.Steps[0]
		ctx, cancel := context.WithTimeout(runtime.NewContext(t.Context(), dag, "run", ""), 8*time.Second)
		defer cancel()
		env := runtime.NewEnv(ctx, step)
		env.Connections = namedSource{credential: k}
		ctx = runtime.WithEnv(ctx, env)
		exec, err := newKubernetes(ctx, step)
		require.NoError(t, err)
		var out bytes.Buffer
		exec.SetStdout(&out)
		require.NoError(t, exec.Run(ctx))
		require.Equal(t, "connected *******\n", out.String())
		data, err := json.Marshal(dag)
		require.NoError(t, err)
		require.NotContains(t, string(data), "identity-only")
		step.ExecutorConfig.Config["namespace"] = "forbidden"
		exec, err = newKubernetes(ctx, step)
		require.NoError(t, err)
		require.ErrorContains(t, exec.Run(ctx), "not permitted")
	}
	require.EqualValues(t, 2, created.Load())
	require.EqualValues(t, 2, deleted.Load())
}

func TestKubernetesConnectionConflicts(t *testing.T) {
	for key, v := range map[string]any{"context": "", "kubeconfig": "secret", "connection": "${name}", "Connection": "other", "namespace": 42} {
		_, err := LoadConfigFromMap(map[string]any{"image": "busybox", "connection": "build", key: v})
		require.Error(t, err, key)
	}
	_, err := NewClient(&Config{Connection: "unresolved"})
	require.ErrorContains(t, err, "runner resolution")
}
