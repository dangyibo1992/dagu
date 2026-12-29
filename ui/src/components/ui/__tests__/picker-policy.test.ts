// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('keeps browser-native pickers out of product views and desktop panels', () => {
  const offenders: string[] = [];
  const nativePicker =
    /<select\b(?!\.)|<input\b[^>]*?\btype\s*=\s*\{?\s*['"](?:date|month|datetime-local|time)['"]|createElement\(\s*['"]select['"]|\.showPicker\s*\(/g;
  for (const root of ['src', '../desktop/splash']) {
    for (const file of readdirSync(root, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (
        !/\.(?:[jt]sx?|html)$/.test(file) ||
        /(?:^|[\\/])(?:__tests__|test|fixtures|__mocks__)[\\/]|\.(?:spec|test|stories)\./.test(
          file
        )
      )
        continue;
      const path = join(root, file);
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(nativePicker)) {
        offenders.push(
          path + ':' + source.slice(0, match.index).split('\n').length
        );
      }
    }
  }
  expect(offenders).toEqual([]);
});
