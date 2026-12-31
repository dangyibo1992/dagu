# Step progress

Use phases to show where a long-running command is spending time. A program
can report sequential work (V1), parallel work (V2), or both in one step.
The step is still the unit of retry. Phase reports cannot change the exit code,
start another command, approve a wait or resume execution at a checkpoint.

## Start from the editor

To see a child workflow's steps, expand **Sub-runs** in the parent step's
details. The step list uses the recorded run state and requires no script
changes. Enable phase reporting only to show work **inside** a command.

In the editable YAML toolbar, open **Step progress example**. The command
and script fields offer the same example under **Progress**. Both actions
copy text to the clipboard and leave your current draft untouched.

- **Copy full YAML** gives you a [runnable Python 3 workflow](../../examples/step-progress/parallel.yaml).
  Paste it into a new workflow to try two concurrent batches.
- **Copy Python helper** gives you the imports and `phase` function for an
  existing Python script. Paste it once, turn on `progress: true` for the
  command step and wrap each batch as shown below. Replace `process(item)`
  with your own operation.

```python
with phase(name, total=len(items)) as advance:
    for item in items:
        process(item)
        advance()
```

Each call creates a separate V2 phase ID. Call `advance()` once per completed
item. The helper writes complete events to stderr under a thread lock, leaving
stdout free for results. It reports success on normal exit and failure before
re-raising an exception. The program owns concurrency and must propagate
worker exceptions. The example calls `result()` on each future. Python's
standard library is sufficient and existing V1 events continue to work.

## Try it locally

Set `progress: true` on a local `run` or `action: exec` step, or a
`kubernetes.run` / `k8s.run` step launched by the local runner. The default is
off. [Distributed workers](distributed-step-progress.md) use the same event
format. Neither protocol addresses individual items inside a `foreach` body.

From the repository root, run the [shell example](../../examples/step-progress/shell.yaml)
with POSIX `sh`, or the [sequential](../../examples/step-progress/python.yaml)
and [parallel](../../examples/step-progress/parallel.yaml) Python examples
with `python3` on the step's PATH. If the interpreter is called `python`, use
`#!python` on the first line of the script. The examples simulate work using sleeps.

```sh
dagu start examples/step-progress/shell.yaml
dagu start examples/step-progress/python.yaml
dagu start examples/step-progress/parallel.yaml
```

Open the run in Dagu using the same data directory. Select the step and open
**Progress**. In the shell example, **patch** shows 26/40 (65%) for five
seconds. **verify** shows a message and elapsed time without a percentage.
In the parallel example, two threads report **Batch A** and **Batch B**.
Watch the four-item batch finish while the eight-item batch continues.
Running phases appear first in start
order, followed by finished phases in reverse start order. Refresh the page
to see the saved phases.
Use **View log** to inspect the program's original output. Treat all phase
reports as claims made by the program.

The [Kubernetes example](../../examples/step-progress/kubernetes.yaml) streams
the same kind of events from an unbuffered Python process. Starting that DAG
creates a Job using the configured Kubernetes context. To verify the real
executor and its merged Pod log path **without a cluster**, use the simulated
client in the following test. It checks a live update, a final line without
a newline, the captured output and the Job's nonzero exit code.

```sh
go test -count=1 ./internal/runtime/builtin/kubernetes -run '^TestStepProgress$'
```

## Emit a sequential phase (V1)

Write one UTF-8 line per event. Begin at column one with `::dagu::`, followed by
a single JSON object. Flush after each line. Prefer one stream throughout the
phase to preserve ordering. Local stdout and stderr are framed separately.
Kubernetes combines them before Dagu receives them.

```text
::dagu::{"event":"phase_start","name":"patch"}
::dagu::{"event":"progress","current":26,"total":40,"message":"Applying updates"}
::dagu::{"event":"phase_end","name":"patch","status":"success"}
::dagu::{"event":"phase_start","name":"verify"}
::dagu::{"event":"phase_end","name":"verify","status":"failed","message":"Pending updates"}
```

| Event | Fields and behavior |
| --- | --- |
| `phase_start` | A nonblank `name` starts a phase. Starting the active name again does nothing. A different name interrupts the old phase. |
| `progress` | Send a `message`, a pair of integer counters, or both. The counters must fit in signed 64-bit integers with `0 ≤ current ≤ total` and `total > 0`. A message-only update clears the counters. An optional `name` must match the active phase. |
| `phase_end` | Supply the active `name` and a `status` of `success`, `failed` or `skipped`. The program must still exit with the appropriate result. |

All events may include `"version":1` (the default) and a `message`. Names
are limited to 128 characters, messages to 512 characters and each entire
event line to 8 KiB including its marker, excluding LF or CRLF. Use plain
text without control characters. Unknown fields, duplicate keys, malformed
JSON, invalid values and unsupported versions remain ordinary log lines.
Updates or ends without a matching active phase have no effect.

## Report parallel phases (V2)

The program starts its own tasks. Use the same `progress: true` setting and
send `"version":2` and a nonblank string `id` on **every** event for each
parallel phase. Serialize complete lines when several tasks share a stream.
The Python example uses a lock only while printing a report.

```text
::dagu::{"version":2,"event":"phase_start","id":"a","name":"Batch"}
::dagu::{"version":2,"event":"phase_start","id":"b","name":"Batch"}
::dagu::{"version":2,"event":"progress","id":"b","current":3,"total":8}
::dagu::{"version":2,"event":"progress","id":"a","current":4,"total":4}
::dagu::{"version":2,"event":"phase_end","id":"a","status":"success"}
::dagu::{"version":2,"event":"progress","id":"b","current":8,"total":8}
::dagu::{"version":2,"event":"phase_end","id":"b","status":"success"}
```

- Choose a unique, case-sensitive ID of up to 128 characters per phase within
  a step execution. Use a new ID for repeated work. A retry can reuse IDs.
- Supply a display `name` on start. Names may repeat. On progress and end,
  omit the name or match it exactly. Counters, messages, time and status
  belong to that ID alone. Other field limits and status values follow V1.
- Duplicate starts for retained IDs and updates to unknown or finished IDs
  are ignored. An ID without version 2 or version 2 without an ID is invalid.
  The V1 phase remains independent. Only another V1 start can replace it.
- The panel counts statuses across retained rows. Each bar uses its own
  total. A failed phase leaves its siblings running. Use separate DAG steps
  when tasks need independent scheduling, retries or dependencies.

## Output and masking

Event lines remain in the logs and in any existing stdout capture. Existing
`fail_on.output` patterns still see those lines. For a local command whose
stdout must be machine-readable, send all events to stderr. For a Kubernetes
Job use a separate output mechanism if the downstream
consumer needs clean data. Keep secrets out of events. Dagu applies log
masking to reported values including IDs and displays messages as plain text.

## History and recovery

The runner assigns receipt times and sequence numbers. A phase left open at
step exit becomes `interrupted`, or `canceled` on cancellation. Each retry
or repeat within the run attempt starts with empty progress. Use **Previous
attempt** to review up to 200 phases and **Latest attempt** to return to live
updates. At the 200-phase limit, a new start drops the oldest finished
phase. If all 200 are running, extra starts are ignored and existing phases
continue to receive updates. Either case sets `truncated`.
Counter updates are coalesced to at most two snapshots
per second. Phase transitions and the final state are saved promptly.
For steps that repeat without a limit, only the most recent ten attempts
are retained. The API returns `earliestAttempt` once that window advances.

The UI uses the run's `progressRevision` to refresh the selected step.
Callers with step log access can request only the phase snapshot, including
on the corresponding sub-DAG step log route. Omit `progressAttempt` to read
the latest execution or pass a one-based number to select an earlier one.

```http
GET /api/v1/dag-runs/{name}/{dagRunId}/steps/{stepName}/log?progress=true&progressAttempt=1
```

The response has empty `content` and an optional `progress` object with
`attempt`, `latestAttempt`, `phases` and `truncated`. A V2 phase adds an
optional `id`. Use `sequence` to identify rows within the execution because
masked IDs may look alike. V1 snapshots need no migration. Normal log requests are
unchanged. Historical logs are never replayed to reconstruct progress.

Back up and rotate the whole run log directory, including its `step-progress/` folder.
Removing the directory also removes the phase history.
The server needs read access to the runner's log directory after restart.
If a write fails, the runner warns once per attempt and the step continues.
Check disk space and directory permissions if progress stops updating.
If the tab never appears, check the opt-in, line prefix, buffering and the
selected attempt. Older records and steps without events keep their usual view.
Remove the `progress` key before reverting to a binary that does not accept it.
