# Git repositories

One Dagu server can sync workflow files from several Git repositories.
Each project keeps its own repository, branch, folder inside the
repository, and credentials. With projects off, Git sync runs the
default repository alone, as before. Turning projects on does not
rewrite `config.yaml` or migrate existing checkouts: the default
project keeps its settings, and each other project starts with Git sync
off until it is configured.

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
remote connection. Each project uses its own source and sync state.

Subsequent pulls leave recorded versions unchanged. Inspect the specific
attempt when comparing retries. Older runs can lack these fields. If a
commit is missing, use the hash to compare YAML versions and leave the
Git origin unknown. The hash covers the workflow YAML alone. Parameters,
base configuration, credentials and supporting files can change the
execution independently.

## Repository picker

Open the Git sync page to see the compact repository picker above the
file list. It lists each project the signed-in user has a role in, with
the project name, repository, branch, state, last sync time, and a
short error when the last sync failed. The repository URL is shown
without credentials, and error text is redacted before display.

Selecting another repository switches the active project through the
project context, so the status, settings, file list, pull, and publish
actions below apply to that project. The current project is marked,
and a project whose Git sync is off is shown as off rather than as an
empty repository. When projects are off, or only one repository is
visible, the picker shows a single-repository badge and does not offer
switching. A failed repository list shows the redacted error with a
retry action; it does not block the rest of the Git sync page.

Settings are edited for the active project. The settings dialog still
shows only the fields the caller may read or change, and saving
refreshes the picker and the active project's status.

## Repository list API

`GET /sync/repositories` returns the Git sync of every project the
caller has a role in, sorted by project name. It is a workspace-wide
list, independent of the active project: passing the `project` query
parameter is rejected with `400`. Each entry carries `project`,
`displayName`, `enabled`, `summary`, and, when configured, `repository`,
`branch`, `path`, `lastSyncAt`, `lastSyncStatus`, and `lastError`.
Optional fields are omitted when unset.

A project that is disabled is still listed, with `enabled: false` and
its state reported as off rather than as a failure; its repository and
branch are empty. A project marked for deletion, whose stores have not
opened yet, or whose Git sync cannot be read is left out, so the list
still serves the remaining projects. While projects are off, the
endpoint lists the default repository alone and requires the caller to
be allowed to read Git sync of the workspace. While projects are on, an
authenticated caller with no role in any project gets an empty list;
unauthenticated callers and callers without the required access are
refused.

The response never includes credentials. Repository URLs have their
userinfo removed, and error text has configured repository
credentials, tokens, SSH material, URL userinfo, authorization headers,
key/value secrets, and recognized token prefixes replaced with
`REDACTED`. Safe error text is returned unchanged.

## Isolation

Each project with Git sync enabled has its own sync service, checkout,
pull and publish operations, and state. A failed pull, retry, or
publish in one project does not stop or overwrite another project's
repository, and its error is reported only on its own entry and status.
The default Git sync leaves out folders claimed by project syncs. If a
project's repository or folder conflicts with the default Git sync or
another project's sync, that project's sync does not run and reports
the conflict as its error, so two syncs never write to the same folder.

Project credentials are stored with the project's settings. Use an
HTTPS token or an SSH private key (`auth.sshKey`) for a project's Git
sync; `auth.sshKeyPath` is only read for `git_sync` in `config.yaml`.

## Limits

- This page and API are read-only views of repository state; they do
  not clone, fetch, or modify repositories. Pull and publish remain
  explicit actions with the caller's existing Git sync permissions.
- The list reads each visible project's status and settings once per
  request. It is not a live stream; use the page refresh action after
  external changes.
- The list is intended for the server's own projects. Remote nodes and
  external authorization deployments keep their existing project
  visibility and Git sync rules.
