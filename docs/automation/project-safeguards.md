# Project access and recovery

## Access changes

A project grant applies to the selected local project. A remote REST request
or event stream requires a server-wide role. Remote workflow validation also
requires developer access and permission to write DAGs. External authorization
policies must grant `workflows.write` for validation.

After a role, grant, account, API key or endpoint project changes, initialize
a new MCP session if the next request returns 404. The server checks new
requests against the session owner. It does not interrupt work already in
flight. A tool may still select another project the same caller can access.

## Git synchronization

Use the project's Git page for a non-default project. The CLI has only the
default project's repository configuration and refuses another project.
Pull once before publishing. If a write conflicts with the last synchronized
repository, branch, path or commit, the HTTP API returns 409.

1. Preserve the local edits and check the project, repository and branch.
2. Pull and inspect the diff. Resolve file conflicts and publish the reviewed
   changes. The force option for a file conflict cannot bypass a changed remote
   branch. Discard reads the version from the last completed sync.
3. If state cannot be read or saved, check storage and permissions. An empty
   display is insufficient evidence that the repositories agree. A push may
   have succeeded before its state write failed. Check the remote and pull
   before retrying. Reload the service after an external repair to clear
   cached state. Keep local work outside the private sync clone.

## Credentials

Pass secret references to the child workflow and resolve them there. Values
declared by the child take precedence over inherited values. Dollar signs
inside resolved secrets stay literal. The parent masks secrets in its record
of child arguments, parallel items and repeat histories. Masking also covers
quoted and JSON-escaped values in logs and progress fields.

For a child invoked by `dag.run`, its own status, output metadata and
startup logs mask known secret values as well. A retry obtains replacement
arguments and parallel items from the parent. Start the retry from the
parent workflow if a direct replay reports masked inputs. A rotated secret
can therefore have a new value on retry.

Masking does not encrypt storage or rewrite historical records. Protect the
dispatch queue and worker transport, which carry the actual execution inputs.
Root arguments, standalone `dag.enqueue` runs and arbitrary evaluated values
can retain input data. Keep secrets out of these inputs and restrict access
to run data and backups.

## Decisions

An API client should send the reviewed node's `approvalIteration` as
`expectedIteration`, including zero before the first push-back. Older callers
may omit the parameter and lose this check. A mismatch returns 409 without
applying the decision. Reload the result and review it before submitting
again. A conflict during resume can also occur after approval was stored.
Read the current run status before taking further action.

[Feishu cards](feishu.md) refer to a specific wait on the default project.
The receiver checks the current grant and card binding. An expired review
cannot decide a later one.

### Distributed file review

Before publishing a waiting state, the coordinator retains the dispatched
workspace bundle under `.waiting-files` in the project's attempt directory.
Keep it with the run during backups and restores. Cache expiry and editing
the source directory do not change the bundle used for a checkpoint resume.
The coordinator checks the attempt, definition and digest on restore.
An ordinary new run or a fresh retry after completion can use new files.

Pre-upgrade worker waits with file dependencies and no verified bundle
require a fresh run. A submitted decision can be saved even when the run
cannot be queued. Check the run before taking any further action. If the
coordinator confirms that a queued resume has lost its snapshot or that
verification failed, the scheduler fails it and disables ordinary retries.
Start a new run and review its files. A temporary storage failure leaves
the task queued. [Upgrade all writers together](fork-releases.md).
This covers dispatched file dependencies.
It cannot freeze external URLs, mounted volumes or later network reads.

## Withdrawing a queued retry

Removing a retry from the queue keeps its prior execution record. A wait
or pending automatic retry can be stopped to prevent further scheduling.
If a pre-upgrade retry lacks a saved outcome but has a start time, its
history stays visible as aborted. A stale withdrawal returns HTTP 409.
Reload the queue before deciding whether to cancel the new retry.

## Tunnel access

A nonempty `tunnel.allowed_ips` replaces the server IP list on tunnel
connections. An empty list inherits it. The tunnel login limit requires
`auth.mode: builtin` and counts failed sign-ins separately. To allow an
administrator to use the terminal through the tunnel, enable both the server
terminal and `tunnel.allow_terminal`. Local OAuth callbacks stay local.
