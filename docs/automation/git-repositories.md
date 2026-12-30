# Git repositories

A project can sync workflows from multiple repositories, even when
projects are turned off. The existing repository is the **default
repository** of that project. Additional repositories have a stable ID
and their own folder, credentials, branch, schedule and sync state.
The default repository can stay unconfigured.

Use one project when the same team can access all the workflows. Use
separate projects when teams need different access to workflows, runs
or secrets. Adding a repository grants no new roles.

## Add a repository

For example, the `cloud` project already syncs `platform` and needs the
workflows from a second repository, `infra`.

1. Open **Git sync** in `cloud`. As an administrator, choose **Add
   repository**.
2. Enter `infra` as the **Repository ID**. Check the proposed local
   folder, `repos/infra`. It must be empty or absent and free of files
   tracked by the default repository.
3. Choose the repository and credentials. Use branch `main` and set
   **Folder in the repository** to `workflows`. Keep **Publish edits
   made in Dagu to the repository** off for pull-only access.
4. Choose **Connect**, select `infra` under **Project repository** and
   pull. Check that `workflows/check-nodes.yaml` appears as
   `repos/infra/check-nodes.yaml` under the project's DAG directory.

| Selection | What changes |
| --- | --- |
| Project | The active project and its access rules. Each project row summarizes its default repository. |
| Project repository | The file list, status, settings, test connection, pull and publish target within that project. |
| Folder in the repository | The remote folder whose contents go under the fixed local folder. Leave it empty for the repository root. |

The ID must start with a lowercase ASCII letter and use up to 48
lowercase letters, digits or hyphens. `default` and Windows device names
such as `con`, `nul` and `com1` are reserved. Choose a unique ID in the
project. You can edit the repository settings later, but the ID and
local folder stay fixed.

## Pull on a GitLab push

Each repository can receive push events independently. The hook is off by
default. It requests the same pull as the **Pull** button. It never publishes
changes or starts a DAG. Scheduled pulls continue as configured.

Use the local node with a built-in administrator session, the encrypted
[operations settings store](operations-settings.md) and a reachable public
HTTPS URL. Configure a single writer for the settings store.

1. Create a dedicated managed secret in the selected Dagu project. Use a
   random token distinct from the Git credentials.
2. In **Git Sync**, select the project repository and choose **Webhook**.
   Check the displayed branch, turn on **Pull on push**, enter the numeric
   GitLab project ID and select the secret reference. Save and copy the URL.
3. In GitLab, add a webhook with that URL and select **Push events**. Use
   the secret value as the **Secret token**. Keep TLS verification on.
4. Push a change to the displayed branch. Check the delivery in GitLab
   and the last synced commit in Dagu. A 202 means queued. The pull result
   appears in the server log. A 204 means the delivery was ignored.

The receiver requires `X-Gitlab-Token`, `X-Gitlab-Event: Push Hook` and
`X-Gitlab-Event-UUID`. The maximum body size is 1 MiB. Other projects,
branches, tags and branch deletions do not cause pulls. Each server process
remembers up to 4,096 event IDs for ten minutes, scoped to a saved binding.
A burst during a pull schedules one follow-up pull. If a pull fails, you
can redeliver the same event ID once the failed pull finishes. Dagu does
not automatically retry a failed webhook pull. Keep scheduled pulls
enabled to catch up after outages or missed deliveries.

Dagu reads the current secret on every delivery. When rotating it, update
GitLab as well. Pausing Git sync stops deliveries but preserves the hook
for the same repository. Disabling the hook invalidates its URL.

Changing the repository, branch, sync path or inventory path invalidates
the old URL and queued deliveries. This also applies when you unlink and
recreate a source with the same ID or switch back to the original branch.
Enable the hook again and update its URL in GitLab.

## What gets synced

- Each repository has a separate checkout outside the DAG directory.
  Pulling or publishing one leaves the others alone. Publish applies to
  the selected repository, including when publishing all changes.
- Additional repositories supply DAGs and supporting files such as
  scripts. Keep the wiki, calendars, skills, A2A publishing files and
  node inventories in the default repository. Additional sources skip
  `wiki/`, `docs/`, `calendars/`, `skills/`, `a2a/`, `inventory/`,
  `inventories/`, `.git/` and `.dagu/` at the sync root. Other supporting
  files, including JSON files, can be synced. Keep secrets out of them.
- Registered folders participate in discovery and scheduling even with
  `dag_discovery.recursive: false`. Keep DAG names and YAML file stems
  unique across the project. For example, `repos/infra/deploy.yml` and
  `repos/apps/deploy.yaml` both use `deploy` as the file identifier.
  Discovery excludes both conflicting definitions until you rename one.
- With sync on and publishing off, the source's DAGs are read-only.
  Users with edit permission can still pull. A local edit that
  conflicts with an incoming change is preserved for review.
- Turning sync off keeps the binding and the workflows. Choose **Unlink
  repository** to stop sync and remove its workflows from discovery.
  Unlinking leaves the local files and the remote repository intact.
  The default repository continues to skip that folder. Inspect any
  remaining files before reusing the ID.

## Configure the default project on the server

Use `git_sync.repositories` in `config.yaml` when deployment settings
should control additional repositories in the default project. The
following example uses a mounted token file and pulls every five
minutes. Replace the example URL and path with your own.

```yaml
git_sync:
  repositories:
    - id: infra
      enabled: true
      repository: https://github.com/example/infra.git
      branch: main
      path: workflows
      push_enabled: false
      auth:
        type: token
        token_file: /run/secrets/infra-token
      auto_sync:
        enabled: true
        on_startup: true
        interval: 300
```

Alternatively, set `DAGU_GITSYNC_REPOSITORIES` to a JSON array using the
same keys. It replaces the YAML list. Both `enabled` and `push_enabled`
default to false for each additional repository. See the
[configuration reference](../reference.md) for Git settings.

Server-managed entries are read-only in the UI and API. Edit their
deployment settings and restart the server. You can still add other IDs
in the UI. Setting only the list leaves the default repository editable.
For other projects, use the UI or the project API.

## Select a repository on the command line

Start the server once to register the mount. The `sync` commands select
repositories in the default project. Omit `--source` to target its primary
repository.

```sh
dagu sync status --source infra
dagu sync pull --source infra
```

## Project API

API paths below are relative to `/api/v1`. Omit `project` when projects
are off. For the example above, send `POST /sync/sources?project=cloud`
with an existing project GitHub connection called `infra-reader`.

```json
{
  "id": "infra",
  "config": {
    "enabled": true,
    "repository": "https://github.com/example/infra",
    "branch": "main",
    "path": "workflows",
    "pushEnabled": false,
    "auth": { "type": "connection", "connection": "infra-reader" }
  }
}
```

| Request | Result |
| --- | --- |
| `GET /sync/sources?project=cloud` | Additional repositories in `sources`. Each has `id`, `mount`, `repository`, `branch`, `path`, `enabled`, `pushEnabled` and `managed`. |
| `POST /sync/sources?project=cloud` | Attach a repository using the body above. Success returns `201`. |
| `POST /sync/pull?project=cloud&sourceId=infra` | Pull only `infra`. |
| `GET /sync/status?project=cloud&sourceId=infra` | Check this source's status and item IDs. Use these IDs in item operations without the local mount prefix. |
| `PUT /sync/config?project=cloud&sourceId=infra` | Update this source, for example with `{"pushEnabled":true}` and credentials with write access. |
| `DELETE /sync/sources/infra?project=cloud` | Unlink the repository. Success returns `204`. |

Omitting `sourceId` or setting it to `default` selects the primary
repository. An unknown source returns `404`. Administrators manage
bindings and settings. Duplicate active IDs and attempts to change
server-managed entries return `409`.

UI and API credentials are encrypted with the server key. For a Git URL
use a token or the SSH key itself (`auth.sshKey`). Keep credentials out
of repository URLs. Only server configuration accepts an SSH key file.

Changing a repository's protocol, host or port requires new
authentication in the same update. Supply a token, the SSH key and
any required passphrase, or a project connection. This also applies to
disabled repositories. Changing only the branch or path on the same
host keeps existing credentials.

## Trace the version used by a run

Read the run details with `GET /dag-runs/{name}/{dagRunId}` in the run's
project. The `dagRunDetails` object can include three fields.

| Field | Meaning |
| --- | --- |
| `definitionId` | The saved workflow identifier. A workflow can have a different display name. |
| `definitionHash` | `sha256:` followed by the full SHA-256 hash of the YAML bytes captured for this attempt. |
| `gitCommit` | The full commit ID verified when the attempt's definition was saved. |

Git sync verifies the tracked path, sync status and hash against the
execution YAML, the file on disk, and the Git blob at the last completed
sync. A local edit, conflict, missing clone or unavailable state leaves
`gitCommit` absent. A [pinned release](git-publish.md) can instead
verify the file against its release manifest. Neither check needs a
remote connection. For a file under a registered `repos/<id>/`
folder, verification uses that source's clone and state. A missing clone
or a detached source cannot borrow a commit from the primary repository.

Subsequent pulls leave recorded versions unchanged. Inspect the specific
attempt when comparing retries. Older runs can lack these fields. If a
commit is missing, use the hash to compare YAML versions and leave the
Git origin unknown. The hash covers the workflow YAML alone. Parameters,
base configuration, credentials and supporting files can change the
execution independently.

## Workspace repository list

`GET /sync/repositories` returns the primary Git sync of every project the
caller has a role in, sorted by project name. It is a workspace-wide
list independent of the active project. Passing `project` returns `400`.
Each entry carries `project`, `displayName`, `enabled`, `summary`, and,
when configured, `repository`, `branch`, `path`, `lastSyncAt`,
`lastSyncStatus` and `lastError`. Optional fields are omitted when unset.

A project with its primary sync off is still listed with `enabled: false`,
even if an additional repository is active. A project marked for deletion,
whose stores have not opened yet, or whose Git sync cannot be read is
left out, so the list still serves the remaining projects. While projects
are off, the endpoint lists the default repository alone and requires
permission to read Git sync of the workspace. While projects are on,
an authenticated caller with no role in any project gets an empty list.
Unauthenticated callers and callers without the required access are
refused.

The response never includes credentials. Repository URLs have their
userinfo removed, and error text has configured repository
credentials, tokens, SSH material, URL userinfo, authorization headers,
key/value secrets, and recognized token prefixes replaced with
`REDACTED`. Safe error text is returned unchanged.

The list reads each visible project's primary status and settings once
per request. Refresh the page after external changes. A failed list
request can be retried independently of the selected repository.

## Upgrade and rollback

A single-repository installation keeps its existing settings, checkout,
local paths and API calls. No data migration is needed. Upgrade all
servers that share a DAG directory before adding repositories. An
older server can ignore `sourceId` and send an operation to its default
repository. It also lacks the folder exclusions. Before rolling back,
stop synchronization, back up the project, and move mounted files out
of the DAG directory.
