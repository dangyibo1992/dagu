// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ShieldAlert } from 'lucide-react';
import type { components } from '@/api/v1/schema';
import RelativeTime from '@/components/ui/relative-time';
import { PlaintextConnection } from '@/features/workers/components/WorkerConnection';
import { useI18n } from '@/i18n/I18nProvider';
import { isUnsetTime } from '@/lib/dagRunTiming';

type H2CCaller = components['schemas']['H2CCaller'];

// Each entry represents one host and reason, not a count of requests.
function H2CCallers({ callers }: { callers: H2CCaller[] }) {
  const { ts } = useI18n();
  if (!callers.length) return null;
  return (
    <div
      data-testid="h2c-callers"
      className="mt-2.5 rounded-md border bg-muted/40 px-2.5 text-xs [overflow-wrap:anywhere]"
    >
      <div className="flex items-center gap-1.5 py-2 font-medium">
        <ShieldAlert aria-hidden className="size-3.5 shrink-0" />
        {ts('Plaintext calls in the last 10 minutes')}
      </div>
      <ul className="divide-y border-t">
        {callers.map((caller) => (
          <li
            key={`${caller.host} ${caller.reason}`}
            className="space-y-1.5 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <bdi className="min-w-0 font-mono">{caller.host}</bdi>
              <RelativeTime
                className="shrink-0 text-muted-foreground"
                timestamp={
                  isUnsetTime(caller.lastCallAt) ? null : caller.lastCallAt
                }
                fallback="—"
                compact
                ago
              />
            </div>
            <PlaintextConnection reason={caller.reason} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export default H2CCallers;
