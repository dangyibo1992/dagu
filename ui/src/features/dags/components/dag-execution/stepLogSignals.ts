// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { stripAnsi } from '@/lib/ansi';

export type StepLogSignal = 'error' | 'warning';

// These are navigation hints, not a verdict on the step. Prefer a level
// field or an explicit prefix (even INFO) over words in a log message.
const levelField =
  /\b(?:level|severity|lvl)["']?\s*[:=]\s*["']?([\p{L}]+)(?![\p{L}\d_])/iu;
const levelMarker =
  /(?:^|[\s[|(【])(err(?:or)?|fatal|panic|critical|failed|exception|warn(?:ing)?|info|debug|trace|fehler|warnung|erreur|avertissement|错误|エラー|警告)(?=$|[\s\]:|)】：])/i;

function classify(raw: string): StepLogSignal | undefined {
  const line =
    raw.includes('\x1b') || raw.includes('\x9b') ? stripAnsi(raw) : raw;
  const field = levelField.exec(line);
  const marker = field ?? levelMarker.exec(line);
  if (!marker) return undefined;
  // A sentence such as "no error found" does not mark an error line.
  if (!field && /\b(?:no|without|zero|0)$/i.test(line.slice(0, marker.index))) {
    return undefined;
  }
  const level = marker[1];
  switch (level?.toLowerCase()) {
    case 'err':
    case 'error':
    case 'fatal':
    case 'panic':
    case 'critical':
    case 'failed':
    case 'exception':
    case 'fehler':
    case 'erreur':
    case '错误':
    case 'エラー':
      return 'error';
    case 'warn':
    case 'warning':
    case 'warnung':
    case 'avertissement':
    case '警告':
      return 'warning';
    default:
      return undefined;
  }
}

/** Index the loaded lines only. Keep their original indexes for context. */
export function indexStepLogSignals(lines: string[]) {
  const counts = { error: 0, warning: 0 };
  const signals = lines.map((line) => {
    const signal = classify(line);
    if (signal) counts[signal]++;
    return signal;
  });
  return { signals, counts };
}
