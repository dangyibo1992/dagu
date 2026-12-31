# Operations settings

Open **Administration → Security → Identity and integrations** (`/administration/operations`) on the local node with a built-in administrator session. The server checks the current account and role on every request. User and role changes use the existing Users page. Remote nodes and external authorization deployments are outside this feature.

## Storage and execution

Use one server writer. Set DAGU_OPS_DIR to an absolute persistent directory and DAGU_OPS_KEY_FILE to a read-only mounted file containing a randomly generated key of at least 32 bytes. The key must remain identical across restarts. Back up the key separately from settings.enc. Replacing it without re-encryption makes saved data unreadable.

The encrypted snapshot includes the latest 200 saved changes, deletions and test results, with actor and timestamp. A stale save returns 409. Reload before editing again. Blank secret inputs retain a saved value. Re-enter credentials after changing a destination. Disable to block use. Delete removes the override, so file and environment defaults can become active again.

**Settings history** filters this snapshot by actor, action, setting, time and result. New integration changes and connection tests also produce a global record in the local audit log. Administrators can match both records using the correlation ID. The audit record excludes draft fields, credentials and test responses. Older snapshot entries remain readable without a correlation ID. Settings history and audit log retention are independent.

The server and local workers need the same mounted paths. Tasks run as the process user and can access these files. Use only trusted workflows and restrict repository write access. Set outbound network policies for the intended identity, credential and webhook endpoints.

## Sign-in

1. Register an OIDC confidential client with authorization code flow and PKCE. Copy the displayed redirect URI into the provider. It must match the public HTTPS URL of this server followed by /personal-oidc/callback.
2. Enter the issuer, client ID and client secret. Open **Administration → Role management** to create named roles with independently selectable permissions (view, execute, edit, delete, calendar management and SSO user administration). Save the role before assigning it. On the **Single sign-on (OIDC)** tab, add a rule matching an exact group from the verified groups array or an individual subject (sub). Select a built-in or saved role. An individual rule overrides group grants. Custom group permissions combine. If built-in group roles also match, the highest built-in role takes precedence.

   A matched identity receives a passwordless account keyed by issuer and subject. An unmatched identity cannot sign in or create an account. Saving OIDC settings or roles invalidates sessions issued by this UI policy. Custom roles are restricted to supported local REST operations. Enable View to browse DAGs. Editing or deleting still requires server write access. User management allows listing and enabling or disabling other non-admin SSO accounts under /users. It never grants credential, password, role or full administrator access. Disable the account for immediate denial. Explicit local bindings are optional and retain their local permissions. With rules configured, a built-in role must match the bound account. Use unbound identities for custom roles. Remove references before deleting a role.
3. Use **Access preview** with a sample subject (`sub`) and exact group names, one per line. You can preview unsaved rules and local bindings even with OIDC disabled or unconfigured. The preview uses saved custom roles and shows which rules contribute, their combined permissions, and any binding conflict. For example, if group `ops` grants Operator and subject `alice` grants Viewer, previewing `alice` in `ops` shows only Viewer. Enter the issuer to include checks for existing disabled SSO accounts. Project and server restrictions still apply.

   Administrators can also use `POST /ops-settings/oidc/preview` with the current settings revision, draft issuer, grants and accounts, and sample subject and groups. The response identifies contributing rules by zero-based index. A custom assignment has the Viewer base role and a separate list of permissions. Preview never sends the client secret, contacts the issuer, creates an account, issues a token or saves the sample.
4. Test discovery. This checks the issuer metadata and HTTPS endpoint URLs. Enable and save, then test sign-in from a private browser window. Keep the original password session open. Disabling takes effect for subsequent logins.

### Custom role scope

A custom role authorizes local REST operations. Project membership,
workspace access, server write and execution settings, and repository
read-only mode still apply. Grant View for normal navigation of workflows
and their runs.

| Permission | Supported actions |
| --- | --- |
| View | Browse workflows, calendars, saved views, missed schedules, backfills, run history, sub-runs and foreach items. Inspect outputs and download logs and artifacts. |
| Execute | Start or enqueue an existing workflow, retry, stop or resume runs, manage backfills and pause or resume scheduling. |
| Edit | Create, validate, edit, rename and pin or unpin workflow definitions. |
| Delete | Delete workflow definitions. |
| Calendars | List, preview and maintain business calendars. |
| SSO users | List accounts and enable or disable non-admin SSO users within the delegated scope. |

For example, assign View and Execute to an on-call group to let members
investigate a run and retry it without granting definition edits. These
permissions do not authorize arbitrary inline workflow execution, approval
decisions, remote node access or administration of Git credentials.

Group membership comes from the verified sign-in claims. Removing a group
at the identity provider takes effect on the next sign-in. To cut off a
current session immediately, disable that SSO account in Dagu.

## Task integration

- **CloudTools → V2** uses a Kubernetes service account when the workflow has an effective `cloudtools.role`. The service URL is the HTTPS origin. The role list refreshes when the enabled tab opens and on request.
- **CloudTools → V1** uses the full HTTPS credentials endpoint for workflows without a role. Both [CloudTools](cloudtools.md) modes can be configured at once.
- **Vault AppRole** uses the HTTPS Vault origin. The test path and field are only used to check access. Workflows select their own [Vault](vault-approle.md) paths.
- **Profiles & Secrets** manages named secret references and runtime profiles. Choose a managed reference for new values that need versioning or rotation.
- **Custom secret** provides one shared value by name to existing workflows using `provider: custom`.

```yaml
secrets:
  - name: API_TOKEN
    provider: custom
    key: team-api
```

The **Git revision pin** tab selects a local checkout under DAGU_OPS_REPOS and a full commit SHA containing a dags directory. Provision the checkout separately. Run `dagpublish --configured --out /path/to/releases` from a trusted release job, following [Git publishing](git-publish.md). Saving does not change the active DAGs directory.

The **Notification webhook** test sends a real HTTPS POST. Use `printf '%s' 'Job complete' | opsnotify` from a task to send a JSON object with a text field. Avoid including credentials or raw logs. Saving does not subscribe to events.
