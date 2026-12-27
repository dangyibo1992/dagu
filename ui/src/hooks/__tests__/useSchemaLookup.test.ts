// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { realSchema } from '@/features/visual-editor/inspector/__tests__/realSchema';
import { useSchemaLookup } from '../useSchemaLookup';

vi.mock('@/contexts/SchemaContext', () => ({
  useSchema: () => ({ schema: null, loading: false, error: null }),
}));

it.skipIf(!realSchema)(
  'looks up the selected step action for parameter documentation',
  () => {
    const path = ['steps', '1', 'with', 'method'];
    const { result, rerender } = renderHook(
      (yaml: string) => useSchemaLookup(path, yaml, realSchema),
      {
        initialProps:
          'steps:\n  - run: hello\n  - action: http.request\n    with:\n      method: GET',
      }
    );
    expect(result.current.propertyInfo).toMatchObject({
      description: 'HTTP method for action: http.request.',
      required: true,
      path,
    });
    expect(result.current.siblingProperties).toContain('url');
    expect(result.current.siblingProperties).not.toContain('shell_args');
    rerender('steps: [');
    expect(result.current.propertyInfo).toBeNull();
  }
);
