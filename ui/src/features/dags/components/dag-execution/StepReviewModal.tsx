import { ReviewScope } from '../approval/ReviewScope';
import { ReviewUnconfirmed } from '../approval/reviewDecision';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Check, RotateCcw, X } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { useEffect, useId, useState } from 'react';
import { components } from '../../../../api/v1/schema';
import PushBackHistory from '../common/PushBackHistory';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nText } from '@/i18n/I18nText';

type Step = components['schemas']['Step'];
type PushBackHistoryEntry = components['schemas']['PushBackHistoryEntry'];

type Props = {
  visible: boolean;
  dismissModal: () => void;
  dagName: string;
  dagRunId: string;
  run: components['schemas']['DAGRunDetails'];
  iteration: number;
  step: Step;
  pushBackHistory?: PushBackHistoryEntry[];
  onApprove?: (inputs: Record<string, string>) => Promise<void>;
  onPushBack?: (inputs: Record<string, string>) => Promise<void>;
};

export function StepReviewModal({
  visible,
  dismissModal,
  step,
  dagName,
  dagRunId,
  run,
  iteration,
  pushBackHistory,
  onApprove,
  onPushBack,
}: Props) {
  const { ts } = useI18n();
  const id = useId();
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [uncertain, setUncertain] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requiredFields = new Set(step.approval?.required);
  const inputFields = Array.from(
    new Set([...(step.approval?.input ?? []), ...requiredFields])
  );
  const valueOf = (field: string) =>
    Object.prototype.hasOwnProperty.call(inputs, field)
      ? (inputs[field] ?? '')
      : '';
  const filled = Array.from(requiredFields).filter((field) =>
    valueOf(field).trim()
  ).length;
  const isValid = filled === requiredFields.size;
  const prompt = step.approval?.prompt || step.description;

  useEffect(() => {
    if (visible) {
      setInputs({});
      setError(null);
      setLoading(false);
    }
  }, [visible]);

  const handleSubmit = async () => {
    const action = onApprove ?? onPushBack;
    if (!action || !isValid || loading || uncertain) return;
    setLoading(true);
    setError(null);
    try {
      await action(inputs);
      dismissModal();
    } catch (err) {
      if (err instanceof ReviewUnconfirmed) setUncertain(true);
      setError(
        err instanceof Error && err.message
          ? err.message
          : ts(onApprove ? 'Failed to approve step' : 'Failed to retry step')
      );
    } finally {
      setLoading(false);
    }
  };

  const actionLabel = ts(onApprove ? 'Approve' : 'Retry');
  const actionIcon = onApprove ? (
    <Check className="h-4 w-4" />
  ) : (
    <RotateCcw className="h-4 w-4" />
  );
  const actionVariant = onApprove ? ('primary' as const) : ('outline' as const);

  return (
    <Dialog open={visible} onOpenChange={() => !loading && dismissModal()}>
      <DialogContent
        hideCloseButton={loading}
        data-testid="approval-review-dialog"
        className="max-h-[90dvh] w-[calc(100%-1rem)] gap-3 overflow-y-auto rounded-lg p-4 sm:max-w-[480px] [overflow-wrap:anywhere]"
      >
        <DialogHeader>
          <DialogTitle className="pr-7 text-base">
            {actionLabel}: {step.name}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {ts(
              onApprove
                ? 'Approving saves this decision and allows the workflow to continue.'
                : 'Retry runs this step again for a new review.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-1.5 rounded-md border bg-muted/40 px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-medium">{dagName}</span>
            <code className="text-muted-foreground">{dagRunId}</code>
          </div>
          <ReviewScope run={run} iteration={iteration} />
          {prompt && <p className="whitespace-pre-wrap text-sm">{prompt}</p>}
        </div>

        <div className="min-w-0 space-y-3">
          {onPushBack && pushBackHistory && pushBackHistory.length > 0 && (
            <I18nProps>
              <PushBackHistory
                history={pushBackHistory}
                title="Previous Push-backs"
              />
            </I18nProps>
          )}

          {inputFields.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">{ts('Review inputs')}</span>
                {requiredFields.size > 0 && (
                  <span
                    role="status"
                    className="rounded bg-muted px-2 py-1 text-muted-foreground tabular-nums"
                  >
                    {ts('Required fields {filled}/{total}', {
                      filled,
                      total: requiredFields.size,
                    })}
                  </span>
                )}
              </div>
              {inputFields.map((field, index) => {
                const isRequired = requiredFields.has(field);
                const fieldId = id + index;
                return (
                  <div key={field}>
                    <label
                      htmlFor={fieldId}
                      className="block text-sm font-medium mb-1"
                    >
                      {field}
                      {isRequired && (
                        <span aria-hidden className="ml-1">
                          *
                        </span>
                      )}
                    </label>
                    <input
                      id={fieldId}
                      type="text"
                      required={isRequired}
                      autoComplete="off"
                      disabled={loading}
                      value={valueOf(field)}
                      onChange={(e) =>
                        setInputs((prev) => ({
                          ...prev,
                          [field]: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-1 text-sm border border-border rounded bg-background focus:outline-none focus:border-ring"
                      placeholder={ts('Enter {field}', { field })}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-sm text-error bg-error-muted p-2 rounded"
            >
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            size="sm"
            variant="ghost"
            onClick={dismissModal}
            disabled={loading}
          >
            <X className="h-4 w-4" />
            <I18nText text={'Cancel'} />
          </Button>
          <Button
            size="sm"
            variant={actionVariant}
            onClick={handleSubmit}
            className="border-foreground bg-foreground text-background hover:bg-foreground/90"
            disabled={loading || !isValid || uncertain}
          >
            {actionIcon}
            {loading ? ts('Submitting decision…') : actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
