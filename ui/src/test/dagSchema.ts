// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JSONSchema } from '@/lib/schema-utils';

export const dagSchemaPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../schemas/dag.schema.json'
);

export function readDAGSchema(): JSONSchema {
  const source = fs.readFileSync(dagSchemaPath, 'utf8');
  // With core.symlinks=false Git writes the exact link target as plain text.
  // Only resolve this known target. Invalid JSON must still fail the test.
  const target = '../internal/cmn/schema/dag.schema.json';
  const json =
    source.trim() === target
      ? fs.readFileSync(
          path.resolve(path.dirname(dagSchemaPath), target),
          'utf8'
        )
      : source;
  return JSON.parse(json) as JSONSchema;
}
