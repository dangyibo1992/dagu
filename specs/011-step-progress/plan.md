# Implementation and verification

## Ownership

1. The YAML loader and embedded schema accept an explicit boolean. The IR
   omits false in stored steps. Existing `ir.StepProgress` still counts
   successful steps in a child run.
2. `OutputCoordinator` adds observers to existing local output streams after
   capture and output matching. Each stream frames its own lines. The Job
   client already merges the two streams. The tracker masks decoded fields,
   bounds history and timestamps changes on receipt.
3. A single writer coalesces updates off the log path. Run status callbacks
   invalidate existing SSE detail views after writes. No history is copied
   into those status records. A step with no reports creates no files.
4. The selected panel uses the step log route with `progress=true`.
   This reuses project and workspace checks. Root and child lookups use
   the same snapshot reader. A revision change refreshes the active panel.
   A terminal run cannot display a stale phase as still running.
5. The attempt log directory owns the snapshots. Run deletion removes its
   `step-progress/` directory with the other auxiliary logs.

## Cost

A line carries at most 8 KiB. Each opt-in execution keeps two bounded partial
lines and up to 200 phases in start order. The ID index holds one entry per
retained V2 phase and one for the active V1 phase. When full, the tracker
evicts the oldest finished phase or declines the new start if all are live.
Numeric snapshots are spaced by at least 500 ms.
Transitions may wake the writer after 50 ms and finish flushes pending state.
A read caps each snapshot at 1 MiB and examines at most the latest and one
requested record. Continuous steps retain ten executions. Other steps keep
their saved attempts until run cleanup. An enabled node with a log path adds
one metadata lookup on the existing run-detail read. Live phase messages
are fetched only while viewing progress. No background polling is added.

## Verification

Run the focused Go tests from the repository root.

```sh
go test ./internal/stepprogress ./internal/cmn/masking ./internal/cmn/logpath
go test ./internal/spec/... ./internal/cmn/schema ./internal/ir
go test ./internal/runtime ./internal/runtime/builtin/kubernetes ./internal/persis/file/dagrun
go test ./api/v1
go test ./internal/service/frontend/api/v1 -run 'StepPhase|StepLog|SubDAGRunDataRequiresRootAndChildWorkspaceAccess'
```

Regenerate the API with `make api` then `pnpm gen:api` in `ui/`. Check that
both generated files match. With frontend dependencies installed, run these
checks in `ui/`.

```sh
pnpm test src/features/dags/components/step-details src/features/workflow-workspace/dock src/features/workflow-workspace/step
pnpm typecheck
pnpm build
```

Build the browser stack with `make test-e2e-build` at the root, then run
`pnpm test:e2e e2e/workspace/step-progress.spec.ts --project=chromium` in
`ui/` on a host with the shell stack and browser installed. Verify that an
anonymous client is denied and a new server using the saved data returns the
same completed history. Use the stub Job client for offline acceptance.
