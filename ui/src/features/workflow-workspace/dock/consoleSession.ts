// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { NodeStatus, Stream, type components } from '@/api/v1/schema';
import type { useClient } from '@/hooks/api';
import { isSubDAGRun } from '@/features/dags/hooks/useStepLogQuery';
import { isRunActive } from '@/features/visual-editor/run/stepRunInfo';
import type { ApiDAGRunDetails as Run } from '../contracts';
import { nodesByStep } from '../data/runFacts';

type Client = ReturnType<typeof useClient>;
type Log = components['schemas']['Log'];
export type Entry = {
  time: number;
  estimated: boolean;
  source: string;
  // Preserve the export label and distinguish real steps named "run".
  event?: { runId: string; prefix: string };
  // Top-level step, independent of stream, child path, and display suffixes.
  stage?: string;
  text: string;
  error: boolean;
};
export type Snapshot = {
  lines: Entry[];
  unavailable: string[];
  trimmed: boolean;
};
type FileState = {
  lines: Entry[];
  complete: boolean;
  // Count physical lines, including blank stderr and rows no longer retained.
  consumed: number;
  lastVisible: boolean;
  lastTime: number;
};
const displayLimits = { rows: 20_000, chars: 8 * 1024 * 1024 };
const root = '/dag-runs/{name}/{dagRunId}';
const sub = '/dag-runs/{name}/{dagRunId}/sub-dag-runs/{subDAGRunId}' as const;
const each = '/steps/{stepName}/foreach';
const pageSize = 4000;

function micros(iso?: string) {
  return iso ? (Date.parse(iso) || 0) * 1000 : 0;
}
export function formatConsoleLine(line: Entry) {
  const date = line.time ? new Date(line.time / 1000).toISOString() : '—';
  return (
    (line.estimated ? '~' : '') + date + ' [' + line.source + '] ' + line.text
  );
}

// A session belongs to one run attempt. Keep completed streams, and reread
// the last line of active streams: a writer may still be extending it.
export class ConsoleSession {
  private files = new Map<string, FileState>();
  private children = new Map<string, Run>();
  private trimmed = false;
  private count = 0;
  private chars = 0;
  constructor(
    private client: Client,
    private remoteNode: string,
    // Only an explicit full download opts out of the live view limits.
    private limits: typeof displayLimits | null = displayLimits
  ) {}

  private trim() {
    if (
      !this.limits ||
      (this.count <= this.limits.rows && this.chars <= this.limits.chars)
    )
      return;
    const files = Array.from(this.files.values());
    const byTime = files
      .flatMap((file) => file.lines)
      .sort((a, b) => a.time - b.time);
    const removed = new Set<Entry>();
    // Leave room for the next page and always keep the newest line.
    for (const line of byTime) {
      if (
        this.count <= 1 ||
        (this.count <= this.limits.rows * 0.9 &&
          this.chars <= this.limits.chars * 0.9)
      )
        break;
      removed.add(line);
      this.count--;
      this.chars -= line.text.length;
    }
    if (!removed.size) return;
    this.trimmed = true;
    for (const file of files) {
      if (file.lastVisible && removed.has(file.lines[file.lines.length - 1]!))
        file.lastVisible = false;
      file.lines = file.lines.filter((line) => !removed.has(line));
    }
  }
  async refresh(
    run: Run,
    signal: AbortSignal,
    progress?: (s: Snapshot) => void
  ): Promise<Snapshot> {
    const client = this.client,
      remoteNode = this.remoteNode;
    const failures = new Set<string>(),
      seen = new Set<string>([run.dagRunId]);
    const tasks: { name: string; read: () => Promise<void> }[] = [];
    const add = (name: string, read: () => Promise<void>) =>
      tasks.push({ name, read });
    const base = isSubDAGRun(run)
      ? { name: run.rootDAGRunName!, dagRunId: run.rootDAGRunId! }
      : { name: run.name, dagRunId: run.dagRunId };
    const messages: Entry[] = [];
    const snapshot = () => ({
      lines: [
        ...Array.from(this.files.values()).flatMap((f) => f.lines),
        ...messages,
      ].sort((a, b) => a.time - b.time),
      unavailable: Array.from(failures),
      trimmed: this.trimmed,
    });
    const visit = (current: Run, prefix: string, parentStage?: string) => {
      const workflowEvent = { runId: current.dagRunId, prefix };
      const nested = current.dagRunId !== base.dagRunId;
      const path = { ...base, subDAGRunId: current.dagRunId };
      const scope = current.dagRunId + '/';
      const child = (id: string, label: string, step: string) => {
        if (!id || seen.has(id)) return;
        seen.add(id);
        add(label, async () => {
          let c = this.children.get(id);
          if (!c) {
            const { data } = await client.GET(sub, {
              params: {
                path: { ...base, subDAGRunId: id },
                query: { remoteNode },
              },
              signal,
            });
            c = data?.dagRunDetails;
            if (signal.aborted) return;
            if (!c || c.dagRunId !== id) throw Error();
            if (!isRunActive(c)) this.children.set(id, c);
          }
          visit(c, label, parentStage ?? step);
        });
      };
      const source = (
        stepName: string,
        stream: Stream,
        started: string | undefined,
        done: boolean,
        item = '',
        bodyStepName = ''
      ) => {
        const scheduler = !stepName;
        const source =
          prefix +
          (scheduler ? 'run' : stepName) +
          (item ? ' #' + item + ' / ' + bodyStepName : '') +
          (stream === Stream.stderr ? ' · stderr' : '');
        const key = JSON.stringify([
          scope,
          current.attemptId,
          stepName,
          item,
          bodyStepName,
          stream,
        ]);
        const file: FileState = this.files.get(key) ?? {
          lines: [],
          complete: false,
          consumed: 0,
          lastVisible: false,
          lastTime: 0,
        };
        if (file.complete) return;
        this.files.set(key, file);
        const page = (start: number) => {
          add(source, async () => {
            const params = {
              path: { ...path, stepName, item, bodyStepName },
              query: { remoteNode, stream, offset: start + 1, limit: pageSize },
            };
            const options = { params, signal };
            const response = scheduler
              ? await client.GET(nested ? `${sub}/log` : `${root}/log`, {
                  params: {
                    path,
                    query: { remoteNode, offset: start + 1, limit: pageSize },
                  },
                  signal,
                })
              : item
                ? await client.GET(
                    nested
                      ? `${sub}${each}/{item}/steps/{bodyStepName}/log`
                      : `${root}${each}/{item}/steps/{bodyStepName}/log`,
                    options
                  )
                : await client.GET(
                    nested
                      ? `${sub}/steps/{stepName}/log`
                      : `${root}/steps/{stepName}/log`,
                    options
                  );
            if (signal.aborted) return;
            const log: Log | undefined = response.data;
            if (!log) {
              if (!done && response.response.status === 404) return;
              throw Error();
            }
            const rows =
              log.lineCount === 0 || (!log.content && !log.lineCount)
                ? []
                : log.content.split('\n');
            if (log.hasMore && !rows.length) throw Error();
            const fallback = micros(started) || micros(current.startedAt);
            if (start < file.consumed && file.lastVisible) {
              this.chars -= file.lines.pop()!.text.length;
              this.count--;
            }
            file.consumed = start + rows.length;
            file.lastVisible = false;
            rows.forEach((text, i) => {
              if (stream === Stream.stderr && !text.trim()) return;
              const explicit =
                log.lineTimes?.[i] ||
                micros(
                  text.match(
                    /^(?:time=|\[|\{"time":")?(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))/
                  )?.[1]
                );
              file.lastTime = explicit || file.lastTime || fallback;
              file.lastVisible = i === rows.length - 1;
              this.count++;
              this.chars += text.length;
              file.lines.push({
                source,
                event: scheduler ? workflowEvent : undefined,
                stage: parentStage ?? (scheduler ? undefined : stepName),
                text,
                time: file.lastTime,
                estimated: !explicit,
                error:
                  stream === Stream.stderr ||
                  /\blevel[=:]"?(error|fatal)\b/i.test(text),
              });
            });
            this.trim();
            if (log.hasMore) page(file.consumed);
            else file.complete = done;
          });
        };
        page(Math.max(0, file.consumed - 1));
      };

      function message(
        label: string,
        text?: string,
        date?: string,
        step?: string
      ) {
        for (const line of text?.split('\n') ?? []) {
          if (!line.trim()) continue;
          messages.push({
            source: prefix + label,
            event: step === undefined ? workflowEvent : undefined,
            stage: parentStage ?? step,
            text: line,
            error: true,
            estimated: true,
            time: micros(date) || micros(current.startedAt),
          });
        }
      }
      if (current.log)
        source('', Stream.stdout, current.startedAt, !isRunActive(current));
      message('run', current.error, current.finishedAt);
      const nodes = Array.from(nodesByStep(current).values());
      for (const n of nodes) {
        const step = n.step.name;
        const done =
          !isRunActive(current) ||
          n.status === NodeStatus.Success ||
          n.status === NodeStatus.Skipped;
        if (n.stdout) source(step, Stream.stdout, n.startedAt, done);
        if (n.stderr && n.stderr !== n.stdout)
          source(step, Stream.stderr, n.startedAt, done);
        message(step, n.error, n.finishedAt, step);
        for (const c of [...(n.subRuns ?? []), ...(n.subRunsRepeated ?? [])]) {
          if (!n.nodeRuns?.total)
            child(
              c.dagRunId,
              prefix +
                step +
                ' / ' +
                (c.dagName || 'child') +
                ' · ' +
                c.dagRunId.slice(-8) +
                ' / ',
              step
            );
        }
        if (n.step.executorConfig?.type === 'foreach' && n.startedAt)
          items(step);
      }
      if (nodes.some((n) => n.nodeRuns?.total)) inventory(1);
      function inventory(page: number) {
        add(prefix + 'nodes', async () => {
          const { data } = await client.GET(
            nested ? `${sub}/node-runs` : `${root}/node-runs`,
            {
              params: { path, query: { remoteNode, page, perPage: 50 } },
              signal,
            }
          );
          if (!data) throw Error();
          for (const row of data.items)
            for (const c of row.runs)
              if (c.dagRunId)
                child(
                  c.dagRunId,
                  prefix + c.step + ' / ' + row.node + ' / ',
                  c.step
                );
          if (page < data.pagination.totalPages) inventory(page + 1);
        });
      }
      function items(stepName: string, parent?: string, page = 1) {
        add(prefix + stepName, async () => {
          const { data } = await client.GET(
            nested ? `${sub}${each}` : `${root}${each}`,
            {
              params: {
                path: { ...path, stepName },
                query: { remoteNode, parent, page, perPage: 50 },
              },
              signal,
            }
          );
          if (!data) throw Error();
          for (const { item } of data.items) {
            add(prefix + stepName + ' #' + item, async () => {
              const { data: detail } = await client.GET(
                nested ? `${sub}${each}/{item}` : `${root}${each}/{item}`,
                {
                  params: {
                    path: { ...path, stepName, item },
                    query: { remoteNode },
                  },
                  signal,
                }
              );
              if (!detail) throw Error();
              for (const b of detail.steps) {
                const done =
                  !isRunActive(current) || b.status === NodeStatus.Success;
                if (b.hasStdout)
                  source(
                    stepName,
                    Stream.stdout,
                    b.startedAt,
                    done,
                    item,
                    b.name
                  );
                if (b.hasStderr)
                  source(
                    stepName,
                    Stream.stderr,
                    b.startedAt,
                    done,
                    item,
                    b.name
                  );
                if (b.foreachParent) items(stepName, b.foreachParent);
                message(
                  stepName + ' #' + item + ' / ' + b.name,
                  b.error,
                  b.finishedAt,
                  stepName
                );
              }
            });
          }
          if (page * 50 < data.total) items(stepName, parent, page + 1);
        });
      }
    };
    visit(run, '');
    // Limit concurrent requests even when a page discovers hundreds of runs.
    let last = Date.now();
    while (tasks.length && !signal.aborted) {
      await Promise.all(
        tasks.splice(0, 6).map(async (task) => {
          try {
            await task.read();
          } catch {
            if (!signal.aborted) failures.add(task.name);
          }
        })
      );
      if (progress && !signal.aborted && Date.now() - last > 500) {
        progress(snapshot());
        last = Date.now();
      }
    }
    return snapshot();
  }
}
