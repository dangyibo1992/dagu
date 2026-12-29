import React from 'react';
import { Status } from '@/api/v1/schema';
import { cn } from '@/lib/utils';
import { StatusDot } from './status-dot';

type StatusIconProps = {
  status?: Status;
  /**
   * The run runs for ever and has no failed step (runDisplayStatus): the
   * icon is a calm heart in the success token, named "Healthy". `status`
   * stays the API status.
   */
  healthy?: boolean;
  /**
   * Gives the icon its own native title (the default). A parent that shows a
   * tooltip of its own turns it off, so that two tooltips do not stack.
   */
  title?: boolean;
  className?: string;
};

function StatusIcon({
  status,
  healthy,
  title,
  className,
}: StatusIconProps): React.JSX.Element | null {
  if (status === undefined || Status[status] === undefined) return null;
  return (
    <StatusDot
      kind="run"
      status={status}
      healthy={healthy}
      showTitle={title}
      className={cn('size-5', className)}
    />
  );
}

export type { StatusIconProps };
export { StatusIcon };
export default StatusIcon;
