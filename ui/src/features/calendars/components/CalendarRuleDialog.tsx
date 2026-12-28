// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/I18nProvider';
import { type Rule, applyRule, readRules, weekdays } from '../dayRules';

type Props = {
  date: string;
  content: string;
  onApply: (content: string) => void;
  onClose: () => void;
};
export function CalendarRuleDialog({ date, content, onApply, onClose }: Props) {
  const { t, ts, locale } = useI18n();
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState(date);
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
      if (date)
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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {date ? t('calendar.date') : t('calendar.rules')}
          </DialogTitle>
          <DialogDescription>{t('calendar.draft')}</DialogDescription>
        </DialogHeader>
        {date ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label>
                {t('calendar.from')}
                <Input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                {t('calendar.to')}
                <Input
                  type="date"
                  min={from}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(options) as Rule[]).map((key) => (
                <Button
                  key={key}
                  variant={rule === key ? 'default' : 'outline'}
                  aria-pressed={rule === key}
                  onClick={() => setRule(key)}
                >
                  {options[key]}
                </Button>
              ))}
            </div>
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
                    variant={days.includes(day) ? 'default' : 'outline'}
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
            <label>
              {t('calendar.through')}
              <Input
                type="date"
                value={through}
                onChange={(e) => setThrough(e.target.value)}
              />
            </label>
          </>
        )}
        {(!initial || error) && (
          <p role="alert" className="text-destructive">
            {t('calendar.error')}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {ts('Cancel')}
          </Button>
          <Button
            disabled={
              !initial || (date ? !from || !to || to < from : !days.length)
            }
            onClick={apply}
          >
            {t('calendar.apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
