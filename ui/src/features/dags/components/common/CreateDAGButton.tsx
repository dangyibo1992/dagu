/**
 * CreateDAGButton component provides a button to create a new DAG.
 *
 * @module features/dags/components/common
 */
import { Button } from '@/components/ui/button';
import { useCanWrite } from '@/contexts/AuthContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { projectLink } from '@/lib/project';
import { Plus, Layers } from 'lucide-react';
import React from 'react';
import { DAGNameInputModal } from '../../../../components/DAGNameInputModal';
import { AppBarContext } from '../../../../contexts/AppBarContext';
import { useClient } from '../../../../hooks/api';
import { defaultDAGSpec } from '../../../../lib/dagSpec';
import {
  workspaceNameForSelection,
  workspaceSelectionKey,
} from '../../../../lib/workspace';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import type { SelectedTemplate } from './TemplatePicker';

const TemplatePicker = React.lazy(() => import('./TemplatePicker'));

/**
 * CreateDAGButton displays a button that opens a prompt to create a new DAG
 * and redirects to the DAG specification page after creation. A label
 * replaces the default "New" text.
 */
function CreateDAGButton({ label }: { label?: string } = {}) {
  const appBarContext = React.useContext(AppBarContext);
  const canWrite = useCanWrite();
  const project = useRequestProject();
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const workspace = workspaceNameForSelection(appBarContext.workspaceSelection);
  if (!canWrite) return null;
  return (
    <NewWorkflow
      key={JSON.stringify([
        remoteNode,
        project,
        workspaceSelectionKey(appBarContext.workspaceSelection),
      ])}
      label={label}
      remoteNode={remoteNode}
      project={project}
      workspace={workspace}
    />
  );
}

function NewWorkflow({
  label,
  remoteNode,
  project,
  workspace,
}: {
  label?: string;
  remoteNode: string;
  project: string;
  workspace: string;
}) {
  const { ts, t } = useI18n();
  const client = useClient();
  const [reuse, setReuse] = React.useState(false);
  const [template, setTemplate] = React.useState<SelectedTemplate>();
  const active = React.useRef(true);
  React.useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [error, setError] = React.useState<string | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const handleClose = () => {
    if (isLoading) return;
    setReuse(false);
    setTemplate(undefined);
    setIsOpen(false);
    setError(null);
  };

  const handleSubmit = async (name: string) => {
    if (isLoading || (reuse && !template)) return;
    setIsLoading(true);
    setError(null);

    try {
      if (template) {
        // Re-check source access and freshness before writing under a new name.
        const { data } = await client.GET('/dags/{fileName}/spec', {
          params: {
            path: { fileName: template.fileName },
            query: {
              remoteNode,
              ...(template.library ? { library: 'true' } : {}),
            },
          },
        });
        if (!active.current) return;
        if (
          !data ||
          data.errors?.length ||
          data.spec !== template.source ||
          JSON.stringify(data.dag?.labels) !== JSON.stringify(template.labels)
        ) {
          setTemplate(undefined);
          setError(
            ts('The template changed or is unavailable. Select it again.')
          );
          setIsLoading(false);
          return;
        }
      }
      const { error, response } = await client.POST('/dags', {
        params: {
          query: {
            remoteNode,
          },
        },
        body: {
          name,
          spec:
            template?.spec ??
            (workspace ? defaultDAGSpec(workspace) : undefined),
        },
      });

      if (!active.current) return;
      if (error) {
        setError(
          response?.status === 409
            ? ts('A workflow with this name already exists.')
            : ts(
                'Could not create the workflow. Check the name, access and YAML.'
              )
        );
        setIsLoading(false);
        return;
      }

      // Success - close modal and redirect
      setIsOpen(false);

      // Redirect to the DAG specification page
      const basePath = window.location.pathname.split('/dags')[0] || '';
      window.location.href = `${basePath}${projectLink(
        `/dags/${name}/spec`,
        project
      )}`;
    } catch {
      setError(
        ts('Could not create the workflow. Check the name, access and YAML.')
      );
      setIsLoading(false);
    }
  };

  return (
    <>
      {label ? (
        <Button variant="primary" onClick={() => setIsOpen(true)}>
          <I18nText text={label} />
        </Button>
      ) : (
        <I18nProps>
          <Button
            aria-label="Create new DAG"
            variant="primary"
            onClick={() => setIsOpen(true)}
          >
            <Plus className="h-4 w-4" />
            <I18nText text={'New'} />
          </Button>
        </I18nProps>
      )}

      <DAGNameInputModal
        isOpen={isOpen}
        onClose={handleClose}
        onSubmit={handleSubmit}
        mode="create"
        isLoading={isLoading}
        externalError={error}
        submitDisabled={reuse && !template}
      >
        <div className="min-w-0 space-y-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="max-w-full whitespace-normal text-xs"
            data-testid="use-workflow-template"
            aria-expanded={reuse}
            disabled={isLoading}
            onClick={() => {
              setReuse(!reuse);
              setTemplate(undefined);
              setError(null);
            }}
          >
            <Layers aria-hidden className="size-3.5" />
            {ts(reuse ? 'Start without a template' : 'Use a workflow template')}
          </Button>
          {isOpen && reuse && (
            <React.Suspense
              fallback={<span role="status">{t('common.loading')}</span>}
            >
              <TemplatePicker
                remoteNode={remoteNode}
                project={project}
                workspace={workspace}
                disabled={isLoading}
                value={template}
                onSelect={(next) => {
                  setError(null);
                  setTemplate(next);
                }}
              />
            </React.Suspense>
          )}
        </div>
      </DAGNameInputModal>
    </>
  );
}

export default CreateDAGButton;
