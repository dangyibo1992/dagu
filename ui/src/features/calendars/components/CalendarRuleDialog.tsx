// SPDX-License-Identifier: GPL-3.0-or-later
import { useState, useEffect, useRef, useId } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';
import { type Rule, applyRule, readRules, weekdays } from '../dayRules';

type Props = {
  range: [string, string] | null;
  onRangeChange: (range: [string, string]) => void;
  inline?: boolean;
  content: string;
  onApply: (content: string) => void;
  onClose: () => void;
};
export function CalendarRuleDialog({
  range,
  onRangeChange,
  inline,
  content,
  onApply,
  onClose,
}: Props) {
  const { t, ts, locale } = useI18n();
  const fieldId = useId();
  const [from, to] = range ?? ['', ''];
  const [name, setName] = useState('');
  const [rule, setRule] = useState<Rule>('holiday');
  const [error, setError] = useState(false);
  const [initial] = useState(() => {
    try {
      return readRules(content);
    } catch {
      return null;
    }
  });
  const [days, setDays] = useState(initial?.days ?? []);
  const [through, setThrough] = useState(initial?.through ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const options = {
    holiday: t('calendar.holiday'),
    work: t('calendar.work'),
    freeze: t('calendar.freeze'),
    reset: t('calendar.reset'),
  };
  const format = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    timeZone: 'UTC',
  });
  function apply() {
    try {
      let result: string;
      if (range)
        result = applyRule(
          content,
          from,
          to,
          rule,
          name.trim() || (rule === 'freeze' ? options.freeze : '')
        );
      else {
        const { doc } = readRules(content);
        doc.set('description', description);
        doc.set(
          'weekdays',
          doc.createNode(weekdays.filter((day) => days.includes(day)))
        );
        if (through) doc.set('through', through);
        else doc.delete('through');
        result = doc.toString({ lineWidth: 0 });
      }
      onApply(result);
      onClose();
    } catch {
      setError(true);
    }
  }
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!inline) return;
    const trigger = document.activeElement;
    const element = panel.current;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (
        trigger instanceof HTMLElement &&
        trigger.isConnected &&
        (document.activeElement === document.body ||
          element?.contains(document.activeElement))
      )
        trigger.focus({ preventScroll: true });
    };
  }, [inline]);
  const fields = (
    <div className="grid min-w-0 gap-3 text-xs [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1 [&_input]:h-8 [&_input]:min-w-0 [&_input]:text-xs">
      {range ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid min-w-0 gap-1">
              <label htmlFor={`${fieldId}-from`}>{t('calendar.from')}</label>
              <DateTimeField
                id={`${fieldId}-from`}
                mode="date"
                value={from}
                onChange={(value) => onRangeChange([value, to])}
              />
            </div>
            <div className="grid min-w-0 gap-1">
              <label htmlFor={`${fieldId}-to`}>{t('calendar.to')}</label>
              <DateTimeField
                id={`${fieldId}-to`}
                mode="date"
                min={from}
                value={to}
                onChange={(value) => onRangeChange([from, value])}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(options) as Rule[]).map((key) => (
              <Button
                key={key}
                size="sm"
                className="h-auto min-h-8 whitespace-normal px-1 py-1"
                variant={rule === key ? 'primary' : 'outline'}
                aria-pressed={rule === key}
                onClick={() => setRule(key)}
              >
                {options[key]}
              </Button>
            ))}
          </div>
          {rule === 'freeze' && (
            <p className="text-muted-foreground">{t('calendar.freezeNote')}</p>
          )}
          {(rule === 'holiday' || rule === 'freeze') && (
            <label>
              {t('calendar.label')}
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
        </>
      ) : (
        <>
          <label>
            {ts('Description')}
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <fieldset>
            <legend>{t('calendar.week')}</legend>
            <div className="flex flex-wrap gap-1">
              {weekdays.map((day, i) => (
                <Button
                  key={day}
                  size="sm"
                  variant={days.includes(day) ? 'primary' : 'outline'}
                  aria-pressed={days.includes(day)}
                  onClick={() =>
                    setDays(
                      days.includes(day)
                        ? days.filter((d) => d !== day)
                        : [...days, day]
                    )
                  }
                >
                  {format.format(new Date(Date.UTC(2024, 0, i + 1)))}
                </Button>
              ))}
            </div>
          </fieldset>
          <div className="grid min-w-0 gap-1">
            <label htmlFor={`${fieldId}-through`}>
              {t('calendar.through')}
            </label>
            <DateTimeField
              id={`${fieldId}-through`}
              mode="date"
              value={through}
              onChange={setThrough}
            />
          </div>
        </>
      )}
      {(!initial || error) && (
        <p role="alert" className="text-destructive">
          {t('calendar.error')}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onClose}>
          {ts('Cancel')}
        </Button>
        <Button
          disabled={
            !initial || (range ? !from || !to || to < from : !days.length)
          }
          size="sm"
          variant="primary"
          onClick={apply}
        >
          {t('calendar.apply')}
        </Button>
      </div>
    </div>
  );
  const title = range ? t('calendar.date') : t('calendar.rules');
  if (inline)
    return (
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        className="order-last w-[21rem] shrink-0 overflow-auto border-l p-4 outline-none"
      >
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {t('calendar.draft')}
        </p>
        {fields}
      </aside>
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('calendar.draft')}</DialogDescription>
        </DialogHeader>
        {fields}
      </DialogContent>
    </Dialog>
  );
}
