// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// The UI container build only has ui/. YamlTools.test.tsx keeps the generated
// example in sync with examples/step-progress/parallel.yaml.
export const phaseHelper = `import json
import sys
from contextlib import contextmanager
from threading import Lock
from uuid import uuid4

output = Lock()


@contextmanager
def phase(name, total):
    phase_id = uuid4().hex
    current = 0

    def emit(event, **fields):
        row = dict(version=2, id=phase_id, event=event, **fields)
        with output:
            print("::dagu::" + json.dumps(row), file=sys.stderr, flush=True)

    def advance():
        nonlocal current
        current += 1
        emit("progress", current=current, total=total)

    emit("phase_start", name=name)
    try:
        yield advance
    except BaseException:
        emit("phase_end", status="failed")
        raise
    else:
        emit("phase_end", status="success")`;

export const phaseUsage = `with phase(name, total=len(items)) as advance:
    for item in items:
        process(item)
        advance()`;

function indent(value: string, spaces: number) {
  return value.replace(/^(.+)$/gm, ' '.repeat(spaces) + '$1');
}

const program = `#!python3
import time
from concurrent.futures import ThreadPoolExecutor

${phaseHelper}


def process(item):
    time.sleep(1)


def work(name, items):
${indent(phaseUsage, 4)}


with ThreadPoolExecutor(max_workers=2) as pool:
    jobs = [pool.submit(work, "Batch A", range(4)),
            pool.submit(work, "Batch B", range(8))]
    for job in jobs:
        job.result()`;

export const parallelProgressYaml = `steps:
  - name: process
    progress: true
    run: |
${indent(program, 6)}
`;
