# Named Kubernetes connections

Use an existing project or workspace connection in either Kubernetes action. This feature uses the fork's local encrypted Connections store. Set `experimental_connections: true` on the server and runners and configure encrypted storage. Protect the web interface with authentication and TLS.

## Administrator setup

1. Select the project or workspace, open **Connections → New connection → Kubernetes**, and choose a unique name. Administration requires a server administrator with management access to that scope.
2. Under **Authentication**, choose **Import kubeconfig**, **Reference a Dagu secret**, or **In-cluster ServiceAccount**. Use **Preview cluster** to inspect the API server, context and namespace. Preview parses configuration without contacting the target API. Changing the selected context reloads its namespace.
3. Set the default namespace. Leave the additional names empty to lock execution to the default, or list exact additional namespaces. Wildcards are invalid. Save.
4. Select a namespace and run **Check saved connection**. The result describes the Dagu server. The check uses Kubernetes [SelfSubjectReview](https://kubernetes.io/docs/reference/access-authn-authz/authentication/) and [SelfSubjectAccessReview](https://kubernetes.io/docs/reference/access-authn-authz/authorization/) without creating a Job, Pod or Secret. Review API unavailability, TLS, connectivity, authentication and denied operations are reported separately.
5. Verify the selected runner using the example below in a disposable namespace. A successful server check cannot establish worker network access, worker ServiceAccount privileges, admission policy, image access or quota.

The standard check requests create, get and delete on batch Jobs, list and get on Pods and get on pods/log. The optional CloudTools check also requests create on Secrets and patch on Jobs. Use least-privilege namespace roles. Restrict which service accounts, volumes and security contexts a Job author can use through Kubernetes admission policy. Treat workflow authors on a shared runner as trusted to execute code on that runner.

## Referencing a kubeconfig

Store a complete, self-contained kubeconfig in a Dagu-managed secret in the same project or workspace. In **Kubeconfig secret reference**, enter its reference (for example, `clusters/production`). Keep the file contents in the secret. Suggestions include enabled, populated Dagu-managed secrets. Typing searches additional pages as needed. You can also use **Load more** or enter the exact reference if suggestions are unavailable. Preview checks the selected secret's contents.

For API clients, use `{"mode":"kubeconfig","secretRef":"clusters/production"}` in the preview request and include the same fields when saving. Omit the `kubeconfig` field. The connection retains the reference, approved API server, context and namespace policy. When rotating the secret, keep the approved endpoint and context unchanged. Repeat the saved connection check and verify the worker mounts described below.

## Workflow

```yaml
steps:
  - name: verify-cluster
    action: kubernetes.run
    with:
      connection: build-cluster
      image: alpine:3.22
      command: /bin/echo connected
      cleanup_policy: delete
```

In the step form, choose an enabled connection and review the effective namespace. Use `namespace` only for an allowed override. The alias `k8s.run` works identically. A connection may be inherited from the DAG-level `kubernetes` block. A step's effective configuration cannot combine a connection with `context` or `kubeconfig`. Keep the name literal. Definitions without a named connection retain the existing discovery behavior.

The API caller, the Pod's `service_account` and temporary CloudTools credentials are three independent identities. The connection supplies only the API client. The DAG, run snapshot and Job manifest carry no imported credentials. A connection cannot supply an HTTP, MCP or secret-export token.

## Runner and rotation rules

- Local execution reads the current credential at step start. There is no global fallback for a missing project or workspace connection. An unavailable, disabled, stale or unauthorized binding stops the step.
- In-cluster mode requires a projected ServiceAccount on the server and each executing runner. The server records the HTTPS API endpoint and CA. The runner reads its own token and must match the approved cluster. Changing the cluster pin requires a new connection.
- For imports, use a self-contained [kubeconfig](https://kubernetes.io/docs/concepts/configuration/organize-cluster-access-kubeconfig/) up to 1 MiB with a bearer token or embedded client certificate and key. Only the selected credential is retained. HTTPS origins use system roots or an embedded CA. Commands, external auth providers, file references, impersonation, proxy URLs, insecure TLS, custom server names and URL paths are rejected. Re-export a minimal context when the source file uses these features.
- Distributed workers require a matching worker build. An authenticated, directly dispatched attempt requests a fresh binding from the coordinator. The binding contains the connection ID, mode, context, namespace policy and a fingerprint. Long-lived keys never travel in the dispatch or token RPC. For imports, set `DAGU_KUBERNETES_CONNECTION_DIR` to an absolute, administrator-managed read-only directory on each trusted worker. Mount the approved file as `<connection-id>.yaml` using the filename shown in the admin view. Do not place this directory in the workflow repository. Use dedicated workers for separate trust domains.
- To rotate, disable the connection, replace the worker mounts, import the new file, confirm the namespace policy, enable and test. A mismatched worker copy is refused. Leaving the file empty while editing preserves the credential. A concurrent edit requires a reload. Disablement applies to future step starts. Already created Jobs continue under their own lifecycle.
- Before removal, review affected saved workflows, including local DAGs. Fix any reported incomplete scan before relying on an empty list. The scan cannot include unsaved drafts, external repositories or historical snapshots. Removal does not rewrite YAML or revoke credentials at the cluster. Remove worker mounts and revoke retired credentials separately.

## Acceptance and design boundaries

Run the example against a test namespace. Observe the Job there, check for `connected` in the step log and verify Job deletion after completion. Repeat with the alias, a permitted override and a denied override. Check that the denied run creates no Job. Repeat on a directly dispatched worker, then rotate the mount and verify that a stale copy fails. Run an existing unnamed workflow unchanged.

The implementation separates credential import, scope checks, runner resolution and the step form. New credential sources can implement the runner interface without adding authentication material to workflow schemas. The test uses self-reviews because workload creation can trigger controllers, produce side effects and consume quota. The distributed design trades an explicit mount for keeping permanent credentials out of task payloads. A future worker-side diagnostic should identify the worker and use the same attempt authorization and namespace checks.
