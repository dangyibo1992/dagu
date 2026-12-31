# Workflow action history

Open **Monitoring → Events → Action history** (`/event-logs?view=actions`).
The page reads the selected node's event store for the current project. It
requires manager or administrator access on the server and in the project when
roles apply. Switching projects or nodes discards the displayed page, filters
and pagination cursor. [Local audit logs](local-audit.md) have separate access
rules, storage and retention.

Use **Action** to select a change and **Search** to apply the filters. Workflow
name, run ID and user ID are exact matches. User ID is the stable account ID
shown below the actor's name. The server returns up to 50 records per page.
**Refresh** returns to the newest page. Select a workflow or run to open it
if it still exists. Renames appear under the new name. Deletions have no link.

| Record | Meaning |
| --- | --- |
| Created, updated, renamed, deleted | The API changed the workflow definition. |
| Approved, rejected, sent back, step status changed | A manual step decision was saved or a push-back was accepted. A saved approval does not guarantee resume succeeded. Sub-workflow decisions use the root run ID. |
| Retry requested, retry with edits | The API accepted a retry. Edited retries point to the newly created run. |
| Stop requested | A stop or cancellation was accepted, including successful requests in a bulk stop. Check the run for its final state. |

The read API is `GET /api/v1/event-logs?remoteNode=local&kind=workflow_action&paginationMode=cursor&limit=50`.
Supply `project` for a named project. The optional `type`, `dagName`,
`dagRunId`, `userId` and `cursor` parameters refine the result. Existing event
queries without a project use the default project's store.

## Coverage and retention

The server records these actions through the workflow API, including approvals
submitted through its handlers. Names and IDs identify the actor and target.
No request bodies, workflow YAML, parameters, approval inputs, rejection
reasons, tokens or headers are copied into action events. Keep secrets out of
account names, workflow names and run IDs.

The scheduler's event collector moves pending events to the searchable log.
Allow time for collection. If no events appear, check the collector,
`event_store.enabled`, the project, the retention setting
`event_store.retention_days` and the active filters. A storage failure does
not roll back an accepted workflow operation.

Events start when the updated server is deployed. There is no backfill for
prior actions, direct edits on disk, Git changes outside the workflow API,
automatic retries or CLI changes that bypass the handlers. Missing actors
remain unknown. Run state alone cannot establish who requested a change.
This history is intended for operational troubleshooting and can be incomplete.
