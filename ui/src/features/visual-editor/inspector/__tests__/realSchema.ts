// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import { dereferenceSchema, type JSONSchema } from '@/lib/schema-utils';
import { dagSchemaPath, readDAGSchema } from '@/test/dagSchema';

const exists = fs.existsSync(dagSchemaPath);

/**
 * The repository DAG schema as written, with its `$ref`s, or null when the
 * test runs without the repository root.
 */
export const rawSchema: JSONSchema | null = exists ? readDAGSchema() : null;

/**
 * The dereferenced repository DAG schema, or null when the test runs
 * without the repository root (for example in a copy of `ui/` only).
 */
export const realSchema: JSONSchema | null = exists
  ? dereferenceSchema(readDAGSchema())
  : null;
