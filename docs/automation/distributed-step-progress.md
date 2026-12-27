# Distributed step progress

A worker can send the [same phase events](step-progress.md) as the local
runner. Use this on self-hosted deployments with worker log storage and
run leases enabled. The coordinator writes progress under the run's log
directory. The API process must be able to read that directory. Workers
need no shared volume for progress.

## Try a remote run

Use a worker with the label `type=shell` and a POSIX shell. Enqueue this
workflow while the scheduler and coordinator are running.

```yaml
name: remote-patch
worker_selector:
  type: shell
steps:
  - id: patch
    progress: true
    run: |
      echo '::dagu::{"event":"phase_start","name":"patch"}'
      echo '::dagu::{"event":"progress","current":26,"total":40}'
      sleep 15
      echo '::dagu::{"event":"phase_end","name":"patch","status":"success"}'
```

Open the step log panel. Confirm that the worker owns the run, that the
counter reaches 26 of 40 during the pause, and that the completed phase
remains visible after reopening the run. If the step never starts, check
the selector and the queue first. A phase report cannot start a step or
change its exit code.

## What reaches the coordinator

- The worker parses stdout and stderr locally, masks decoded values using
  the log masker and publishes complete snapshots. Avoid putting credentials
  in event lines. Those lines are still part of normal log and output capture.
- The coordinator checks the project, live lease, worker, run, root, attempt,
  enabled step and execution number. It chooses the file path from its own
  log directory. A progress-only report cannot create a run, renew a lease
  or update run status.
- Within each execution, a higher revision replaces the previous snapshot.
  Replaying an acknowledged revision leaves the receipt time unchanged.
  The phase timestamps use the worker clock. The last report time uses the
  coordinator clock. Quiet commands can have an old report time even while
  the worker continues heartbeating.
- A revision jump or skipped execution sets `gap`. This can happen when
  pending snapshots are coalesced during a slow connection. The newest
  snapshot contains the retained phases. The indicator does not imply
  that a command failed. The separate `truncated` flag describes the
  200-phase history limit.

## Boundaries and recovery

Counters are sampled at most twice per second. Phase changes can publish
sooner. Each task queues up to 64 pending snapshots or 2 MiB, whichever
limit is reached first. A newer snapshot for the same execution replaces
the queued version. At capacity the worker drops the oldest pending
snapshot. Each snapshot must fit in a 1 MiB record including coordinator
metadata. Unbounded repeats retain the last ten executions.

The sender retries without blocking the command's output pipe. While a
lease is still valid, the coordinator accepts a reconnect and deduplicates
replays. The worker also attaches pending snapshots that fit within the
RPC budget to the final status. The coordinator saves them before making
the terminal state visible. A worker crash loses its in-memory queue.
An expired lease, a full disk or an oversized final report can leave an
incomplete history. Check worker connectivity, lease freshness and the
coordinator's log directory. Neither side reconstructs history by parsing
stored logs.

## Rolling upgrades and testing

Follow the [fork upgrade procedure](fork-releases.md). Deploy coordinator
support before enabling progress on workers. A worker without the capability
flag has no distributed phase history. An older coordinator can reject
progress-only reports and still receive normal status updates. This
compatibility concerns the progress transport only. Binaries predating
the YAML option may reject workflow definitions that contain it.

Run `go test -count=1 ./internal/intg/distr -run '^TestWorkerStepProgress'`
to exercise an isolated worker and coordinator. The reconnect test injects
two unavailable progress calls and loses one acknowledgment after storage.
After verifying the live counter at 26 of 40, it starts a peer, stops the
original coordinator and waits for the same execution to report 39 of 40
through the peer. The retry test checks that the first failed execution
remains viewable after success.
