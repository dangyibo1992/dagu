# Local audit logs

Open **Monitoring → Events → Audit logs** or navigate to `/audit-logs`.
Search by actor, action or target. Select a row to inspect the request,
resource identifiers and outcome. Use the correlation ID to follow related
operations. Approval and resumption have separate outcomes. Approval can
succeed even when resuming the run fails.

## Access

- A project manager can read the selected project's records. The server
  checks project access and filters by the immutable project ID before
  counting and paging. Reusing a project name does not restore its history.
- Global records, remote-node queries and installations without projects
  require a signed-in server administrator. Anonymous access is denied.
- The authenticated endpoint is `GET /api/v1/audit`. Use `project` to
  select a project, or `globalOnly=true` for records outside projects.
  Search and result filters apply before `offset` and `limit`.

## Storage

The local server records audit metadata by default. These settings are
top-level keys in `config.yaml`.

```yaml
audit:
  enabled: true
  retention_days: 7
```

Files rotate by UTC day. The retention job removes files older than the
cutoff. A nonpositive retention period disables automatic removal.
Disabling audit logging makes the local endpoint unavailable. It does
not erase stored files or disable workflow action history.

Terminal submissions record the connection ID and submission status.
They do not capture command text or infer command success. Run parameters,
approval inputs and raw errors are excluded from audit details. Old entries
are filtered on read. Existing files and backups are not rewritten, so
restrict filesystem access. Audit delivery is best effort. Missing records
cannot be recovered from the action history.

## Upgrading

The UI no longer polls for commercial entitlements. The local audit log
needs no cloud account. Existing integration clients retain their legacy
endpoints where required for maintenance. New Git bindings use a URL and
local credentials. Existing linked repositories remain usable until you
explicitly change authentication. Existing public webhook relays can be
maintained or disabled. New webhooks use local endpoints.

## Local accounts

With built-in authentication, administrators can add password accounts
under **Users → Add user** or with `POST /api/v1/users`. SSO accounts
continue to use their identity provider. The last enabled local
administrator is protected.

The form defaults to Viewer. Choose a built-in role or a custom role
defined in Settings. The API returns available definitions in
`GET /api/v1/users` under `customRoles`. For a custom role, send its ID
in `customRoleId` with `role` set to `viewer`. To switch back to a
built-in role, send an empty `customRoleId` in the user PATCH request.
Changes to custom permissions require signing in again.

For access limited to specific projects, set `workspaceAccess` to
`{"all":false,"grants":[]}` and supply `projectGrants`, for example
`[{"project":"infra","role":"operator"}]`. A project grant must allow
the requested operation in addition to the custom role. Creation rejects
nonempty project grants if projects are disabled.

When audit logging is enabled, `user_create` captures the acting
administrator and outcome. Successful entries include the target user,
role and scope. The audit log does not store the submitted password.
