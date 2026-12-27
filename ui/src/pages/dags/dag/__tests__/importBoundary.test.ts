// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  findForbiddenStaticImports,
  MERMAID_FORBIDDEN,
} from '@/testing/importGraph';

// The workspace preloads at idle. Optional panels load on demand.
describe('workflow page import boundary', () => {
  it(
    'keeps project creation and the activity hook out of startup',
    { timeout: 60_000 },
    () => {
      expect(
        findForbiddenStaticImports(
          ['index.tsx'],
          [
            'components/project/ProjectDialogs.tsx',
            'features/activity/hooks/useGettingStarted.ts',
            'pages/connections/shared.tsx',
          ]
        )
      ).toEqual([]);
    }
  );

  // The scan parses the whole reachable tree; under a parallel run it can
  // take longer than the default 5 s.
  it(
    'keeps Mermaid and optional panels out of the preload',
    { timeout: 60_000 },
    () => {
      expect(
        findForbiddenStaticImports(
          ['pages/dags/dag/index.tsx'],
          [
            ...MERMAID_FORBIDDEN,
            'features/dags/components/dag-details/NotificationsTab.tsx',
            'features/dags/components/dag-details/IncidentsTab.tsx',
            'features/dags/components/dag-details/DAGWikiTab.tsx',
            'features/backfills/components/DAGBackfillsTab.tsx',
            'pages/connections/NewConnectionDialog.tsx',
            'features/visual-editor/run/SaveDiffDialog.tsx',
            'pkg:react-diff-viewer-continued',
          ]
        )
      ).toEqual([]);
    }
  );
});
