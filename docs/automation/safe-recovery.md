# Recover a workflow run

Open the run in its project and check the workflow, run ID, status, and
failed step logs before acting. Check the destination system for partial
changes. A command can have changed a resource even if it failed to report
success. Phase progress does not establish that a command is safe to repeat.

| Observation | Next action |
| --- | --- |
| A command failed | Inspect the failing step’s log. Retry just that step when its outputs and dependencies are understood. Include downstream steps only if they should repeat. |
| Queued | Inspect capacity, queue order and worker availability. Submitting another run may duplicate the work. |
| Waiting for a person | Open the waiting step. Use its approval or human task controls. |
| Decision saved but resume failed | Resume the existing run from Actions. Do not repeat the decision. |
| Reviewed files missing or damaged | Start a new run and request a fresh review. The original approval cannot authorize replacement files. |
| Snapshot verification unavailable | Restore storage access, then refresh and verify the original snapshot. A temporary read failure does not establish that files are missing. |
| Worker disconnected or lease expired | Check the assigned worker’s heartbeat and verify that the original process has stopped before retrying. |
| A request timed out | Inspect the latest attempt and history. A missing response does not prove that the server rejected the operation. |

## Choose the operation

- **Retry** uses the stored workflow. A normal retry can retain successful
  steps. Service restart policies may already be scheduling another attempt.
  A queued retry still waits for capacity.
- **Retry step** targets one step of a root or child run. Review the listed
  downstream steps before including them. Bypassing preconditions can change
  which commands execute.
- **Reschedule as a new run** starts the workflow from the beginning. Check
  whether the current file or stored YAML is selected, then verify the new
  name and run ID. A new run can repeat completed external changes.
- **Edit and retry** requires permission to edit and run workflows. Preview
  the new definition and selected outputs. The API excludes approval and
  human task steps in either definition from the list of reusable steps,
  including explicitly requested skips.
- **Update status** changes a recorded result without executing commands.
  Marking a step successful can cause a later retry to skip it. This action
  cannot complete approval or human task steps. The dialog initially focuses
  Cancel and invalidates a stale selection.

## Verify recovery

When a status write has an uncertain result, the UI reads the same run and
step back, including the child identifier where applicable. A later attempt
does not confirm the original change. Retry requests are never automatically
reposted after a lost response. For new runs with a server-assigned ID, check
execution history because the response may be the only source of the ID.

For a local regression check, run the following commands from the repository
root. The tests use temporary run data and simulated browser requests.

```sh
go test ./internal/service/frontend/api/v1 -run 'Test(ManualStatusRespectsApproval|EditRetryManualGates|PlanEditRetrySteps|UpdateDAGRunStepStatus|UpdateSubDAGRunStepStatus)'
cd ui
pnpm exec vitest run runSafety.test stepStatusGate.test useStepRunActions.test DAGRunActions.test DAGRunBatchActions.test StepRetryDialog.test RunActionsCluster.test RunSplitButton.test
```
