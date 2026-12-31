// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as Popover from '@radix-ui/react-popover';
import { Check, Copy, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useRaisedLayerClass } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/I18nProvider';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import { YamlSnippet } from './YamlSnippet';
import {
  parallelProgressYaml,
  phaseHelper,
  phaseUsage,
} from './parallelProgressExample';

/** A copy-only example, shared by the YAML toolbar and the script field. */
export function ProgressExample({ inScript = false }: { inScript?: boolean }) {
  const { ts } = useI18n();
  const raised = useRaisedLayerClass();
  const label = ts('Step progress example');
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={inScript ? 'xs' : 'icon-sm'}
          data-testid={
            inScript ? 'script-progress-example' : 'step-progress-example'
          }
          title={label}
          aria-label={label}
        >
          <ListChecks aria-hidden />
          {inScript && ts('Progress')}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          align="end"
          sideOffset={5}
          collisionPadding={8}
          className={cn(
            'z-[80] max-h-[var(--radix-popover-content-available-height)] w-[min(26rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg outline-none',
            raised
          )}
        >
          <ExampleContent />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ExampleContent() {
  const { ts } = useI18n();
  const [copied, setCopied] = useState<'yaml' | 'helper' | 'failed'>();
  const [expanded, setExpanded] = useState(false);
  async function copy(kind: 'yaml' | 'helper') {
    const text = kind === 'yaml' ? parallelProgressYaml : phaseHelper;
    const done = await copyText(text);
    setCopied(done ? kind : 'failed');
    if (!done) setExpanded(true);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-medium">
          {ts('Parallel phases · Python 3')}
        </strong>
        <code className="text-muted-foreground">{'progress: true'}</code>
      </div>
      <p className="leading-relaxed text-muted-foreground">
        {ts(
          'Sub-run steps appear automatically. For progress inside a script, enable progress on the step and add the Python helper.'
        )}
      </p>
      <pre className="overflow-x-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-5">
        {phaseUsage}
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="xs"
          variant="primary"
          data-testid="copy-progress-yaml"
          onClick={() => void copy('yaml')}
        >
          {copied === 'yaml' ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === 'yaml' ? ts('Copied') : ts('Copy full YAML')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => void copy('helper')}
        >
          {copied === 'helper' ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === 'helper' ? ts('Copied') : ts('Copy Python helper')}
        </Button>
      </div>
      {copied === 'failed' && (
        <p role="status" className="text-muted-foreground">
          {ts('Copy failed. Select and copy the preview manually.')}
        </p>
      )}
      <details
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          {ts('Full YAML example')}
        </summary>
        {expanded && (
          <YamlSnippet
            source={parallelProgressYaml}
            className="mt-2 max-h-64 select-text rounded-md border bg-muted/30 p-2 leading-5"
          />
        )}
      </details>
    </div>
  );
}
