// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Bell,
  FlaskConical,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Save,
  Settings,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import {
  components,
  NotificationEventType,
  NotificationProviderType,
} from '../../../../api/v1/schema';
import { FeishuAccessDialog } from '@/pages/settings/operations/FeishuAccessDialog';
import {
  useIsAdmin,
  useCanChangeNotificationChannels,
} from '../../../../contexts/AuthContext';
import { useConfig } from '../../../../contexts/ConfigContext';
import { useRequestProject } from '../../../../contexts/ProjectContext';
import { useRemoteNode } from '../../../../contexts/RemoteNodeContext';
import {
  DAGLocalTargetsSection,
  DAGSubscriptionsSection,
  InheritedNotificationRoutesCard,
  NotificationOverviewCard,
  TestDeliveryDialog,
} from './notifications/NotificationSections';
import {
  authHeaders,
  blankTarget,
  DEFAULT_NOTIFICATION_EVENTS,
  defaultDraft,
  deliveryLabel,
  DraftSubscription,
  DraftTarget,
  draftFromAPI,
  isApprovalChannel,
  isFeishu,
  type DraftChannel,
  NotificationSettings,
  readError,
  subscriptionInput,
  targetInput,
  testEventForTarget,
} from './notifications/notificationDrafts';
import { useNotificationSettings } from './notifications/useNotificationSettings';
import { useProjectLabel } from '@/contexts/ProjectContext';
import { projectLink } from '@/lib/project';
import { eventCoverage, testDestinations } from './notifications/eventCoverage';
import { useI18n } from '@/i18n/I18nProvider';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';

type NotificationsTabProps = {
  fileName: string;
  workspaceName?: string;
  /** Called with the unsaved-changes state when it changes, and once on mount. */
  onDirtyChange?: (dirty: boolean) => void;
};

type DAGNotificationHeaderProps = {
  isDAGConfigured: boolean;
  loadFailed: boolean;
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  canSave: boolean;
  isResetting: boolean;
  testingTargetId: string | null;
  testableDestinationCount: number;
  onRefresh: () => void;
  onTestAll: () => void;
  onConfigureDAG: () => void;
  onResetDAG: () => void;
  onSave: () => void;
};

function DAGNotificationHeader({
  isDAGConfigured,
  loadFailed,
  hasUnsavedChanges,
  isSaving,
  canSave,
  isResetting,
  testingTargetId,
  testableDestinationCount,
  onRefresh,
  onTestAll,
  onConfigureDAG,
  onResetDAG,
  onSave,
}: DAGNotificationHeaderProps) {
  const canChangeChannels = useCanChangeNotificationChannels();
  const project = useRequestProject();
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            <I18nText text={'Workflow notifications'} />
          </h2>
          <p className="text-xs leading-5 text-muted-foreground">
            <I18nText
              text={
                'This workflow inherits rules by default. Configure a workflow override only when it needs different events or destinations.'
              }
            />
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 @3xl:shrink-0 @3xl:justify-end">
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="h-4 w-4" />
            <I18nText text={'Refresh'} />
          </Button>
          {!loadFailed && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={onTestAll}
                disabled={
                  hasUnsavedChanges ||
                  testableDestinationCount === 0 ||
                  testingTargetId !== null
                }
              >
                {testingTargetId === '__all__' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FlaskConical className="h-4 w-4" />
                )}
                <I18nText text={'Send test'} />
              </Button>
              {isDAGConfigured ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onResetDAG}
                    disabled={isResetting || isSaving}
                  >
                    {isResetting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    <I18nText text={'Reset to inherit'} />
                  </Button>
                  <Button
                    size="sm"
                    onClick={onSave}
                    disabled={
                      !hasUnsavedChanges || isSaving || isResetting || !canSave
                    }
                  >
                    {isSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <I18nText text={'Save changes'} />
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={onConfigureDAG}>
                  <Settings className="h-4 w-4" />
                  <I18nText text={'Configure workflow override'} />
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-border">
        <span className="inline-flex h-8 items-center gap-1.5 border-b-2 border-foreground px-2 text-xs font-medium text-foreground">
          <Bell className="h-4 w-4 text-foreground" />
          <I18nText text={'This workflow'} />
        </span>
        <Link
          to={projectLink('/notification-rules', project)}
          className="inline-flex h-8 items-center gap-1.5 border-b-2 border-transparent px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <RouteIcon className="h-4 w-4" />
          <I18nText text={'Rules'} />
        </Link>
        {canChangeChannels && (
          <Link
            to="/notification-channels"
            className="inline-flex h-8 items-center gap-1.5 border-b-2 border-transparent px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <Mail className="h-4 w-4" />
            <I18nText text={'Channels'} />
          </Link>
        )}
      </div>
    </div>
  );
}

function NotificationsTab({
  fileName,
  workspaceName,
  onDirtyChange,
}: NotificationsTabProps) {
  const { ts } = useI18n();
  const config = useConfig();
  const remoteNode = useRemoteNode();
  const canChangeChannels = useCanChangeNotificationChannels();
  const project = useRequestProject();
  const query = useMemo(() => {
    const params = new URLSearchParams({ remoteNode });
    if (project) params.set('project', project);
    return `?${params.toString()}`;
  }, [project, remoteNode]);
  const {
    draft,
    setDraft,
    hasDAGSettings,
    setHasDAGSettings,
    channels,
    effectiveRoutes,
    effectiveRouteSourceLabel,
    isLoading,
    error,
    loadError,
    setError,
    testResults,
    setTestResults,
    fetchData,
  } = useNotificationSettings({
    apiURL: config.apiURL,
    fileName,
    query,
    workspaceName,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(hasUnsavedChanges);
  }, [hasUnsavedChanges]);
  // While projects are on, the project's rules stand in for Global ones.
  const projectLabel = useProjectLabel();
  const localizedRouteSourceLabel =
    effectiveRouteSourceLabel !== 'Global rules'
      ? ts('{workspace} workspace rules', {
          workspace: workspaceName ?? '',
        })
      : projectLabel
        ? ts('{project} project rules', { project: projectLabel })
        : ts('Global rules');
  const [testReview, setTestReview] = useState<{
    destinations: DraftChannel[];
    eventType: NotificationEventType;
    targetId?: string;
  } | null>(null);
  useEffect(() => {
    setTestReview(null);
  }, [query, fileName, workspaceName, draft, channels, effectiveRoutes]);
  const [testingTargetId, setTestingTargetId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetVisible, setResetVisible] = useState(false);
  const [deleteTargetIndex, setDeleteTargetIndex] = useState<number | null>(
    null
  );
  const [deleteSubscriptionIndex, setDeleteSubscriptionIndex] = useState<
    number | null
  >(null);
  const inheritedDestinationCount = effectiveRoutes.filter(
    (route) => route.enabled && route.channelEnabled
  ).length;
  const testableDestinationCount = hasDAGSettings
    ? draft.targets.length + draft.subscriptions.length
    : inheritedDestinationCount;
  const hasDAGDestinations =
    draft.targets.length > 0 || draft.subscriptions.length > 0;

  const canAuthorize =
    useIsAdmin() && config.authMode === 'builtin' && remoteNode === 'local';
  const [accessFor, setAccessFor] = useState('');
  const scopeKey = JSON.stringify([project, fileName]);
  const accessOpen = canAuthorize && accessFor === scopeKey;
  const [stepsFailed, setStepsFailed] = useState(false);
  const needsSteps =
    accessOpen ||
    draft.subscriptions.some((sub) =>
      isApprovalChannel(
        channels.find((channel) => channel.id === sub.channelId)
      )
    );
  // The editor may have an unsaved name. Authorize only the saved definition
  // returned alongside its eligible steps, while subscriptions keep their file key.
  const [approval, setApproval] = useState<{
    name: string;
    steps: string[];
  }>();
  const approvalSteps = approval?.steps;
  useEffect(() => {
    setApproval(undefined);
    setStepsFailed(false);
    if (!needsSteps) return;
    const controller = new AbortController();
    void fetch(
      `${config.apiURL}/dags/${encodeURIComponent(fileName)}${query}`,
      { headers: authHeaders(), signal: controller.signal }
    )
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const { dag } = (await response.json()) as {
          dag?: components['schemas']['DAGDetails'];
        };
        if (!dag) throw new Error();
        if (!controller.signal.aborted) {
          setStepsFailed(!dag.name);
          setApproval({
            name: dag.name,
            steps: (dag.steps || [])
              .filter(
                (step) =>
                  step.approval &&
                  !step.approval.required?.length &&
                  !step.humanTask
              )
              .map((step) => step.name),
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStepsFailed(true);
      });
    return () => controller.abort();
  }, [config.apiURL, fileName, query, needsSteps]);

  const refreshSettings = async () => {
    await fetchData();
    setHasUnsavedChanges(false);
  };

  const updateTarget = (
    index: number,
    updater: (target: DraftTarget) => DraftTarget
  ) => {
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      targets: current.targets.map((target, targetIndex) =>
        targetIndex === index ? updater(target) : target
      ),
    }));
  };

  const updateSubscription = (
    index: number,
    updater: (subscription: DraftSubscription) => DraftSubscription
  ) => {
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      subscriptions: current.subscriptions.map((subscription, subIndex) =>
        subIndex === index ? updater(subscription) : subscription
      ),
    }));
  };

  const addSubscription = () => {
    const used = new Set(draft.subscriptions.map((sub) => sub.channelId));
    const channel = channels.find((item) => item.id && !used.has(item.id));
    if (!channel?.id) {
      setError('Save a channel before adding another subscription.');
      return;
    }
    const channelId = channel.id;
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      subscriptions: [
        ...current.subscriptions,
        {
          channelId,
          enabled: true,
          events: isApprovalChannel(channel)
            ? [NotificationEventType.dag_run_waiting]
            : [],
        },
      ],
    }));
  };

  const addLocalTarget = () => {
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      targets: [
        ...current.targets,
        blankTarget(NotificationProviderType.email),
      ],
    }));
  };

  const saveSettings = async () => {
    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      const steps = new Set<string>();
      for (const sub of draft.subscriptions) {
        if (
          !isApprovalChannel(
            channels.find((channel) => channel.id === sub.channelId)
          )
        )
          continue;
        const step = sub.approvalStep?.trim();
        if (!step) throw new Error(ts('Select a waiting step'));
        if (steps.has(step))
          throw new Error(
            ts('Only one approval destination is allowed per step.')
          );
        steps.add(step);
        // A stale step must not prevent an operator from disabling its route.
        if (!draft.enabled || !sub.enabled) continue;
        if (approvalSteps && !approvalSteps.includes(step))
          throw new Error(ts('Select a waiting step'));
        if (!draft.events.includes(NotificationEventType.dag_run_waiting))
          throw new Error(
            ts(
              'Enable Waiting in workflow events before saving an approval route.'
            )
          );
      }
      const body: components['schemas']['UpdateDAGNotificationsRequest'] = {
        enabled: draft.enabled,
        events: draft.events,
        targets: draft.targets.map(targetInput),
        subscriptions: draft.subscriptions.map(subscriptionInput),
      };
      const response = await fetch(
        `${config.apiURL}/dags/${encodeURIComponent(fileName)}/notifications${query}`,
        {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(body),
        }
      );
      if (!response.ok) {
        throw new Error(
          await readError(response, 'Failed to save notifications')
        );
      }
      const data = (await response.json()) as NotificationSettings;
      setDraft(draftFromAPI(data));
      setHasDAGSettings(true);
      setHasUnsavedChanges(false);
      setNotice(ts('Workflow notifications saved'));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save notifications'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const reviewTest = (targetId?: string, events?: NotificationEventType[]) => {
    if (hasUnsavedChanges || isLoading || testingTargetId) return;
    const eventType =
      targetId || hasDAGSettings
        ? testEventForTarget(draft, events)
        : effectiveRoutes.find(
            (route) =>
              route.enabled && route.channelEnabled && route.events.length
          )?.events[0] || DEFAULT_NOTIFICATION_EVENTS[0]!;
    const destinations = testDestinations(
      hasDAGSettings ? draft : null,
      channels,
      effectiveRoutes,
      eventType,
      targetId
    );
    if (!destinations.length) {
      setTestResults([]);
      setError(null);
      setNotice(ts('No destinations to test'));
      return;
    }
    setTestReview({ destinations, eventType, targetId });
  };

  const testNotifications = async () => {
    if (!testReview || hasUnsavedChanges || isLoading || testingTargetId)
      return;
    const { destinations, targetId, eventType } = testReview;
    setTestReview(null);
    setTestingTargetId(targetId || '__all__');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `${config.apiURL}/dags/${encodeURIComponent(fileName)}/notifications/test${query}`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ targetId, eventType }),
        }
      );
      if (!response.ok) {
        throw new Error(
          await readError(response, 'Failed to send test notification')
        );
      }
      const data =
        (await response.json()) as components['schemas']['TestDAGNotificationResponse'];
      // Provider failures may echo the signed URL or app credentials.
      const results = (data.results || []).map((result) =>
        result.provider === NotificationProviderType.feishu ||
        result.provider === NotificationProviderType.lark
          ? { ...result, error: undefined }
          : result
      );
      setTestResults(results);
      const failedResults = results.filter((result) => !result.delivered);
      if (failedResults.length > 0) {
        setError(ts('Some notifications could not be delivered.'));
        return;
      }
      setNotice(
        results.length > 0
          ? ts('Test delivered')
          : ts('No destinations to test')
      );
    } catch (err) {
      setError(
        destinations.some(isFeishu)
          ? ts('Some notifications could not be delivered.')
          : err instanceof Error
            ? err.message
            : ts('Failed to send test notification')
      );
    } finally {
      setTestingTargetId(null);
    }
  };

  const configureDAGOverride = () => {
    setHasDAGSettings(true);
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...defaultDraft(),
      targets: current.targets,
      subscriptions: current.subscriptions,
    }));
    setTestResults([]);
    setNotice(null);
  };

  const resetDAGSettings = async () => {
    setResetVisible(false);
    setIsResetting(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `${config.apiURL}/dags/${encodeURIComponent(fileName)}/notifications${query}`,
        {
          method: 'DELETE',
          headers: authHeaders(),
        }
      );
      if (!response.ok && response.status !== 404) {
        throw new Error(
          await readError(response, 'Failed to reset notifications')
        );
      }
      setDraft(defaultDraft());
      setHasDAGSettings(false);
      setTestResults([]);
      setHasUnsavedChanges(false);
      setNotice(ts('DAG now inherits notification rules'));
      await fetchData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to reset notifications'
      );
    } finally {
      setIsResetting(false);
    }
  };

  const removeTarget = () => {
    if (deleteTargetIndex === null) return;
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      targets: current.targets.filter(
        (_, index) => index !== deleteTargetIndex
      ),
    }));
    setDeleteTargetIndex(null);
  };

  const removeSubscription = () => {
    if (deleteSubscriptionIndex === null) return;
    setHasUnsavedChanges(true);
    setDraft((current) => ({
      ...current,
      subscriptions: current.subscriptions.filter(
        (_, index) => index !== deleteSubscriptionIndex
      ),
    }));
    setDeleteSubscriptionIndex(null);
  };

  const loadFailed = !!loadError && !isLoading;
  const header = (
    <DAGNotificationHeader
      isDAGConfigured={hasDAGSettings}
      loadFailed={loadFailed}
      hasUnsavedChanges={hasUnsavedChanges}
      isSaving={isSaving}
      canSave={draft.events.length > 0}
      isResetting={isResetting}
      testingTargetId={testingTargetId}
      testableDestinationCount={testableDestinationCount}
      onRefresh={refreshSettings}
      onTestAll={() => reviewTest()}
      onConfigureDAG={configureDAGOverride}
      onResetDAG={() => setResetVisible(true)}
      onSave={saveSettings}
    />
  );

  if (loadFailed) {
    return (
      <div className="@container space-y-3">
        {header}
        <Card>
          <CardContent className="py-4 text-sm text-destructive">
            {loadError}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="@container space-y-3">
      {header}

      {isLoading && (
        <Card>
          <CardContent className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <I18nText text={'Refreshing notifications...'} />
          </CardContent>
        </Card>
      )}

      {testReview && (
        <TestDeliveryDialog
          destinations={testReview.destinations}
          disabled={hasUnsavedChanges || isLoading || testingTargetId !== null}
          onClose={() => setTestReview(null)}
          onConfirm={testNotifications}
        />
      )}
      <NotificationOverviewCard
        coverage={
          isLoading
            ? []
            : eventCoverage(
                hasDAGSettings ? draft : null,
                channels,
                effectiveRoutes
              )
        }
        draft={draft}
        isDAGConfigured={hasDAGSettings}
        hasDAGDestinations={hasDAGDestinations}
        hasUnsavedChanges={hasUnsavedChanges}
        inheritedSourceLabel={localizedRouteSourceLabel}
        error={error}
        notice={notice}
        testResults={testResults}
        onEnabledChange={(enabled) => {
          setHasUnsavedChanges(true);
          setDraft((current) => ({ ...current, enabled }));
        }}
        onEventsChange={(events) => {
          setHasUnsavedChanges(true);
          setDraft((current) => ({ ...current, events }));
        }}
      />

      {canAuthorize && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAccessFor(scopeKey)}
          >
            {ts('Feishu approval permissions')}
          </Button>
        </div>
      )}
      {accessOpen && (
        <FeishuAccessDialog
          key={scopeKey}
          dag={approval?.name}
          project={project}
          steps={approvalSteps}
          failed={stepsFailed}
          onClose={() => setAccessFor('')}
        />
      )}
      {hasDAGSettings ? (
        <DAGSubscriptionsSection
          approvalSteps={approvalSteps}
          unsaved={hasUnsavedChanges}
          draft={draft}
          channels={channels}
          testingTargetId={testingTargetId}
          manageChannelsHref={
            canChangeChannels ? '/notification-channels' : undefined
          }
          onAdd={addSubscription}
          onUpdate={updateSubscription}
          onDelete={setDeleteSubscriptionIndex}
          onTest={reviewTest}
        />
      ) : (
        <InheritedNotificationRoutesCard
          sourceLabel={localizedRouteSourceLabel}
          routes={effectiveRoutes}
          manageRulesHref={projectLink('/notification-rules', project)}
        />
      )}

      {hasDAGSettings && (
        <DAGLocalTargetsSection
          unsaved={hasUnsavedChanges}
          draft={draft}
          testingTargetId={testingTargetId}
          onAdd={addLocalTarget}
          onUpdate={updateTarget}
          onDelete={setDeleteTargetIndex}
          onTest={reviewTest}
        />
      )}

      <I18nProps>
        <ConfirmDialog
          title="Reset workflow override"
          buttonText="Reset"
          visible={resetVisible}
          dismissModal={() => setResetVisible(false)}
          onSubmit={resetDAGSettings}
        >
          <I18nText
            text={
              projectLabel
                ? 'Remove this workflow override and inherit the project notification rules?'
                : 'Remove this workflow override and inherit workspace or Global notification rules?'
            }
          />
        </ConfirmDialog>
      </I18nProps>

      <I18nProps>
        <ConfirmDialog
          title="Delete destination"
          buttonText="Delete"
          visible={deleteTargetIndex !== null}
          dismissModal={() => setDeleteTargetIndex(null)}
          onSubmit={removeTarget}
        >
          <I18nText text={'Delete'} />{' '}
          {deleteTargetIndex !== null && draft.targets[deleteTargetIndex] ? (
            deliveryLabel(draft.targets[deleteTargetIndex])
          ) : (
            <I18nText text={'target'} />
          )}
          ?
        </ConfirmDialog>
      </I18nProps>

      <I18nProps>
        <ConfirmDialog
          title="Delete subscription"
          buttonText="Delete"
          visible={deleteSubscriptionIndex !== null}
          dismissModal={() => setDeleteSubscriptionIndex(null)}
          onSubmit={removeSubscription}
        >
          <I18nText text={'Delete this subscription?'} />
        </ConfirmDialog>
      </I18nProps>
    </div>
  );
}

export default NotificationsTab;
