// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CopyButton } from '@/components/ui/copy-button';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { X } from 'lucide-react';
import * as React from 'react';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nTemplate } from '@/i18n/I18nTemplate';
import { I18nText } from '@/i18n/I18nText';

const RESTART_DISMISSED_KEY = 'restart-banner-dismissed';

// This fork is deployed manually. Ignore release offers from older servers
// and show only the local signal that the running binary was replaced.
export function UpdateBanner() {
  const config = useConfig();
  const isAdmin = useIsAdmin();
  if (!isAdmin || !config.restartRequired) return null;

  return (
    <RestartNotice key={config.version} version={config.version}>
      {config.restartCommand ? (
        <I18nTemplate
          text="A new Dagu binary is installed. Run {command} to restart and use it."
          values={{ command: <Command text={config.restartCommand} /> }}
        />
      ) : (
        <I18nText text="A new Dagu binary is installed. Restart Dagu to use it." />
      )}
      {config.restartStopsRuns && (
        <>
          {' '}
          <I18nText text="The restart also ends runs in progress." />
        </>
      )}
    </RestartNotice>
  );
}

function RestartNotice({
  version,
  children,
}: {
  version: string;
  children: React.ReactNode;
}) {
  const [dismissed, setDismissed] = React.useState(
    () => localStorage.getItem(RESTART_DISMISSED_KEY) === version
  );

  if (dismissed) return null;

  const handleDismiss = () => {
    localStorage.setItem(RESTART_DISMISSED_KEY, version);
    setDismissed(true);
  };

  return (
    <div className="bg-violet-50 dark:bg-[#1c1840] border-b border-violet-200 dark:border-[#3a3170] px-4 py-1.5 flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 text-violet-900 dark:text-violet-200">
        {children}
      </span>
      <I18nProps>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 p-0.5 hover:bg-violet-100 dark:hover:bg-[#2a2452] rounded"
          aria-label="Dismiss update notification"
        >
          <X className="h-4 w-4" />
        </button>
      </I18nProps>
    </div>
  );
}

function Command({ text }: { text: string }) {
  const { ts } = useI18n();
  return (
    <span className="inline-flex items-center gap-0.5 align-middle">
      <code className="font-mono bg-violet-100 dark:bg-[#2a2452] px-1 rounded text-xs">
        {text}
      </code>
      <CopyButton
        text={text}
        label={ts('Copy command')}
        size="sm"
        className="-my-1 hover:bg-violet-100 dark:hover:bg-[#2a2452]"
      />
    </span>
  );
}
