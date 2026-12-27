import { useI18n } from '@/i18n/I18nProvider';
import { ServiceUptime } from './ServiceUptime';
import {
  Copy,
  ExternalLink,
  Globe,
  Lock,
  TriangleAlert,
  Network,
} from 'lucide-react';
import type { components } from '../../../api/v1/schema';
import { Button } from '@/components/ui/button';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { cn } from '../../../lib/utils';
import { I18nText } from '@/i18n/I18nText';

type TunnelStatusResponse = components['schemas']['TunnelStatusResponse'];

interface TunnelStatusCardProps {
  data: TunnelStatusResponse | undefined;
  isLoading: boolean;
  error?: string;
}

// Only surface a public address. Credentials and signed query strings
// must not end up in the status panel, a tooltip, or the clipboard.
function tunnelAddress(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return value;
  } catch {
    return;
  }
}

function TunnelStatusCard({ data, isLoading, error }: TunnelStatusCardProps) {
  const { ts } = useI18n();
  const { copied, copy } = useCopyFeedback();

  const getStatusColor = (status: string | undefined) => {
    switch (status) {
      case 'connected':
        return 'bg-success';
      case 'connecting':
      case 'reconnecting':
        return 'bg-warning';
      case 'error':
        return 'bg-error';
      default:
        return 'bg-muted-foreground';
    }
  };

  const getStatusLabel = (status: string | undefined) => {
    switch (status) {
      case 'connected':
        return 'Connected';
      case 'connecting':
        return 'Connecting…';
      case 'reconnecting':
        return 'Reconnecting…';
      case 'error':
        return 'Error';
      case 'disabled':
        return 'Disabled';
      default:
        return 'Unknown';
    }
  };

  const enabled = data?.enabled && data.status !== 'disabled';
  const address = enabled ? tunnelAddress(data.publicUrl) : undefined;
  const handleCopyUrl = () => {
    if (address) {
      void copy(address);
    }
  };

  const handleOpenUrl = () => {
    if (address) {
      window.open(address, '_blank', 'noopener,noreferrer');
    }
  };

  const providerLabels: Record<string, string> = {
    tailscale: 'Tailscale',
  };
  const providerLabel = data?.provider
    ? providerLabels[data.provider] || data.provider
    : '';

  return (
    <div
      data-testid="tunnel-status"
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-card [overflow-wrap:anywhere]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted/40 px-3 py-2.5">
        <div aria-hidden="true" className="text-muted-foreground">
          {!enabled || error || data.isPublic === undefined ? (
            <Network className="size-4" />
          ) : data.isPublic ? (
            <Globe className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
        </div>
        <h2 className="text-sm font-semibold">
          <I18nText text={'Tunnel Service'} />
        </h2>
        {enabled && !error && data.isPublic !== undefined && (
          <span className="ml-auto text-xs text-muted-foreground">
            {data?.isPublic ? (
              <I18nText text={'Public'} />
            ) : (
              <I18nText text={'Private'} />
            )}
          </span>
        )}
      </div>

      {/* Content */}
      <div className="px-3 py-3">
        {isLoading && !data && !error && (
          <div className="text-xs text-muted-foreground">
            <I18nText text={'Loading...'} />
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-center gap-2 text-xs">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {ts('Failed to load data')}
          </div>
        )}

        {!error && data && (
          <div className="space-y-2">
            {/* Status Row */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                aria-hidden="true"
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  getStatusColor(enabled ? data.status : 'disabled')
                )}
              />
              <span className="font-medium">
                {ts(getStatusLabel(enabled ? data.status : 'disabled'))}
              </span>
              {/* Provider & Mode */}
              {providerLabel && (
                <span className="font-mono text-muted-foreground">
                  {providerLabel}
                  {data?.mode && ` (${data.mode})`}
                </span>
              )}

              {/* Uptime */}
              {enabled && data.status === 'connected' && (
                <ServiceUptime startedAt={data.startedAt} />
              )}
            </div>
            {/* URL Row */}
            {address && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs font-mono text-foreground bg-muted px-1.5 py-1 rounded min-w-12 flex-1 select-all [overflow-wrap:anywhere]">
                  {address}
                </code>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6"
                  onClick={handleCopyUrl}
                  title={ts('Copy URL')}
                  aria-label={ts('Copy URL')}
                >
                  <Copy className="h-3 w-3" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6"
                  onClick={handleOpenUrl}
                  title={ts('Open in new tab')}
                  aria-label={ts('Open in new tab')}
                >
                  <ExternalLink className="h-3 w-3" />
                </Button>
                {copied && (
                  <span role="status" className="text-xs text-foreground">
                    <I18nText text={'Copied!'} />
                  </span>
                )}
              </div>
            )}

            {/* Error Message */}
            {enabled && data.publicUrl && !address && (
              <p role="alert" className="text-xs text-muted-foreground">
                {ts('Tunnel address hidden. Check the service configuration.')}
              </p>
            )}
            {data.error && (
              <div
                role="alert"
                className="text-xs border bg-muted/40 px-2 py-1 rounded"
              >
                {ts('Tunnel connection failed. Check the server logs.')}
              </div>
            )}

            {/* Disabled State */}
            {!enabled && (
              <div className="text-xs text-muted-foreground">
                <I18nText
                  text={
                    'Tunnel is not enabled. Start the server with --tunnel flag to enable.'
                  }
                />
              </div>
            )}
          </div>
        )}

        {!error && !data && !isLoading && (
          <div className="text-xs text-muted-foreground">
            <I18nText text={'Tunnel status unavailable'} />
          </div>
        )}
      </div>
    </div>
  );
}

export default TunnelStatusCard;
