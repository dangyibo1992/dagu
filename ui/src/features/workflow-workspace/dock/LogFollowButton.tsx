// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ArrowDownToLine } from 'lucide-react';
import type { RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/I18nProvider';

export function LogFollowButton({
  active,
  following,
  disabled,
  onFollow,
  viewport,
}: {
  active: boolean;
  following: boolean;
  disabled: boolean;
  onFollow: (follow: boolean) => void;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const { ts } = useI18n();
  const pressed = active && following && !disabled;
  const label = ts(active ? 'Live' : 'Show latest lines');
  return (
    <Button
      size="xs"
      variant={pressed ? 'secondary' : 'ghost'}
      aria-label={label}
      title={label}
      aria-pressed={active ? pressed : undefined}
      disabled={active && disabled}
      onClick={() => {
        if (active) onFollow(!following);
        else if (viewport.current)
          viewport.current.scrollTop = viewport.current.scrollHeight;
      }}
    >
      <ArrowDownToLine />
      {active && label}
    </Button>
  );
}
