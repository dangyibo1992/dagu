# Frontend loading review

## What loads when

The entry point mounts the project selector. It requests the creation dialog
only after an administrator chooses **New project**. Setup reads the checklist
storage key from a pure helper, so that clearing the key does not import the
activity hook or the connection UI.

The workflow preload still includes the canvas, the overview and the tab
strip. Wiki, notifications, incidents and backfills load when their active
tab renders. Existing access and schedule checks run before the tab renders.
The connection picker checks a small provider map and requests the wizard only
when opened. The save diff stays behind its existing dynamic import. Removing
the unused re-export keeps the diff viewer out of the static editor graph.

Each optional action can now cost a first-use chunk request. Suspense is local
to the panel or dialog so the underlying workspace stays mounted. The editor
tests cover selecting a connection, opening the wizard and issuing undo with
the draft and wizard intact.

## Measured scope

Snapshot on 2026-12-27. Both graphs used the same fork working tree. For the
before graph only the affected imports and modules were restored to their
pre-change versions. Counts include each reachable local TypeScript source
once, with UTF-8 sizes normalized to LF. A route row includes the entry point.

| Static roots | Before modules | After modules | Before bytes | After bytes | Bytes deferred |
| --- | ---: | ---: | ---: | ---: | ---: |
| Entry | 163 | 159 | 2,337,835 | 2,287,158 | 50,677 |
| Entry and home | 165 | 161 | 2,345,264 | 2,294,587 | 50,677 |
| Entry and workflow | 820 | 785 | 7,007,770 | 6,574,557 | 433,213 |

The workflow graph also lost the static edge to
`react-diff-viewer-continued`. These totals exclude package contents, styles,
assets and dynamic imports. Source includes types and unused exports that a
production optimizer can remove. The existing local production entry measured
1,359,722 bytes on disk before this change. No new production bundle or
browser timing was measured here. The static savings cannot be subtracted
from that file size or converted into latency estimates.

## Reproduce

Run the following from `ui/` with Node 22.23 or later and dependencies
installed. Use the same command on each revision under comparison.

```sh
node --experimental-strip-types --input-type=module <<'JS'
import { findForbiddenStaticImports as walk } from './src/testing/importGraph.ts';
import { readFileSync } from 'node:fs';
for (const page of ['', 'pages/home/index.tsx', 'pages/dags/dag/index.tsx']) {
  const roots = ['index.tsx', page].filter(Boolean);
  const files = walk(roots, [/\.tsx?$/]).map(hit => hit.chain.at(-1));
  const bytes = files.reduce((total, file) => total + Buffer.byteLength(
    readFileSync('src/' + file, 'utf8').replaceAll('\r\n', '\n')
  ), 0);
  console.log(roots, files.length, bytes);
}
JS
```

The [import tests](../../ui/src/pages/dags/dag/__tests__/importBoundary.test.ts)
check which modules are deferred, independent of edits to labels and unrelated
files. Before promoting a production build, compare compressed entry and idle
requests against an equivalent build, then exercise the first opening and
reopening of each optional tab on a cold and warm cache.
