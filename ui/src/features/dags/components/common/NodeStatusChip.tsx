/**
 * NodeStatusChip component displays a chip with appropriate styling based on node status.
 *
 * @module features/dags/components/common
 */
import type { ReactNode } from 'react';
import { NodeStatus } from '@/api/v1/schema';
import { StatusGlyph } from '@/components/ui/status-dot';
import { useI18n } from '@/i18n/I18nProvider';
import { getStatusClass, statusLabelText } from '@/lib/status-utils';
import { cn } from '@/lib/utils';

/**
 * Props for the NodeStatusChip component
 */
type Props = {
  /** Status code of the node */
  status: NodeStatus;
  /** Text to display; an API status label such as `not_started` is shown as readable text. */
  children: ReactNode;
  /** Size variant of the chip */
  size?: 'sm' | 'md' | 'lg';
};

/**
 * NodeStatusChip displays a styled badge based on the node status
 */
function NodeStatusChip({ status, children, size = 'md' }: Props) {
  const { ts } = useI18n();
  const statusClass = getStatusClass(status);
  const label =
    typeof children === 'string' ? ts(statusLabelText(children)) : children;

  // Size classes
  const sizeClasses = {
    sm: 'text-xs py-0.5 px-2',
    md: 'text-sm py-1 px-3',
    lg: 'text-base py-1.5 px-4',
  };

  const isRunning = status === NodeStatus.Running;

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-full font-medium',
        statusClass,
        sizeClasses[size]
      )}
    >
      <StatusGlyph kind="step" status={status} className="mr-1.5 size-[1em]" />
      <span
        role={isRunning ? 'status' : undefined}
        aria-label={isRunning && typeof label === 'string' ? label : undefined}
        className="font-medium break-keep text-nowrap whitespace-nowrap"
      >
        {label}
      </span>
    </div>
  );
}

export default NodeStatusChip;
