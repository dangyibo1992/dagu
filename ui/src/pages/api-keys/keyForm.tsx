// Copyright (C) 2026 Yota Hamada
// SPDX-License-Identifier: GPL-3.0-or-later

import { useContext, useState } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { APIKeyAllowedSurfaces, components, UserRole } from '@/api/v1/schema';
import {
  defaultWorkspaceAccess,
  normalizeWorkspaceAccess,
  WorkspaceAccessEditor,
} from '@/components/WorkspaceAccessEditor';
import {
  hasProjectAccess,
  ProjectAccessEditor,
  projectAccessOf,
  projectAccessPayload,
  type ProjectAccess,
} from '@/components/project/ProjectAccessEditor';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AppBarContext } from '@/contexts/AppBarContext';
import { useIsAdmin } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useProjects } from '@/contexts/ProjectContext';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import {
  buildMCPServerURL,
  buildMCPSetupPrompt,
} from '@/features/mcp-clients/mcpSetupPrompt';

type WorkspaceAccess = components['schemas']['WorkspaceAccess'];
type ProjectGrant = components['schemas']['ProjectGrant'];

/** Access as the API returns it for a key or a service account. */
type SavedAccess = {
  role: UserRole;
  workspaceAccess: WorkspaceAccess;
  projectGrants?: ProjectGrant[];
};

/** The access a form edits, in both of its shapes: projects on and off. */
export type AccessDraft = {
  role: UserRole;
  workspaceAccess: WorkspaceAccess;
  projectAccess: ProjectAccess;
};

export const DEFAULT_SURFACES: APIKeyAllowedSurfaces[] = [
  APIKeyAllowedSurfaces.rest_api,
  APIKeyAllowedSurfaces.mcp,
];

/**
 * The draft of saved access, or of new access. A manager who is not an admin
 * gives roles only in the projects they manage, and no server-wide role, as
 * the server allows.
 */
export function accessDraftOf(
  saved: SavedAccess | undefined,
  isAdmin: boolean
): AccessDraft {
  if (saved) {
    return {
      role: saved.role,
      workspaceAccess: normalizeWorkspaceAccess(saved.workspaceAccess),
      projectAccess: projectAccessOf(
        saved.role,
        saved.workspaceAccess,
        saved.projectGrants
      ),
    };
  }
  return {
    role: UserRole.viewer,
    workspaceAccess: defaultWorkspaceAccess(),
    projectAccess: { role: isAdmin ? UserRole.viewer : null, grants: [] },
  };
}

/**
 * The fields of a create or update request that carry access. While projects
 * are on, an update leaves out what the edit left as saved.
 */
export function accessPayload(
  draft: AccessDraft,
  projectsOn: boolean,
  saved?: SavedAccess
) {
  if (projectsOn) {
    return projectAccessPayload(draft.projectAccess, saved);
  }
  return {
    role: draft.workspaceAccess.all ? draft.role : UserRole.viewer,
    workspaceAccess: draft.workspaceAccess,
    projectGrants: undefined,
  };
}

/** Why the draft cannot be sent, or null when it can. */
export function accessError(
  draft: AccessDraft,
  projectsOn: boolean,
  needRole: string,
  saved?: SavedAccess
): string | null {
  if (projectsOn) {
    // An edit that leaves access as saved sends none, so needs no check.
    // Workspace grants the editor does not show stay unless the edit sends
    // workspace access, and they still give a role.
    const payload = projectAccessPayload(draft.projectAccess, saved);
    const keepsWorkspaces =
      !payload.workspaceAccess &&
      (saved?.workspaceAccess.grants.length ?? 0) > 0;
    const changed = Object.keys(payload).length > 0;
    return changed && !hasProjectAccess(draft.projectAccess) && !keepsWorkspaces
      ? needRole
      : null;
  }
  if (!draft.workspaceAccess.all && draft.workspaceAccess.grants.length === 0) {
    return 'Select at least one workspace';
  }
  return null;
}

/** Edits a role with workspace access, or project roles while projects are on. */
export function AccessFields({
  value,
  onChange,
}: {
  value: AccessDraft;
  onChange: (next: AccessDraft) => void;
}) {
  const projects = useProjects();
  const isAdmin = useIsAdmin();
  const appBarContext = useContext(AppBarContext);
  const grantable = isAdmin
    ? projects.projects
    : projects.projects.filter((project) => project.role === UserRole.manager);

  if (projects.enabled) {
    return (
      <ProjectAccessEditor
        value={value.projectAccess}
        onChange={(projectAccess) => onChange({ ...value, projectAccess })}
        projects={grantable}
        roleDisabled={!isAdmin}
      />
    );
  }
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="role">
          <I18nText text={'Role'} />
        </Label>
        <Select
          value={value.workspaceAccess.all ? value.role : UserRole.viewer}
          onValueChange={(v) => onChange({ ...value, role: v as UserRole })}
          disabled={!value.workspaceAccess.all}
        >
          <SelectTrigger id="role">
            <I18nProps>
              <SelectValue placeholder="Select role" />
            </I18nProps>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="admin">
              <I18nText text={'Admin - Full access'} />
            </SelectItem>
            <SelectItem value="manager">
              <I18nText
                text={
                  'Manager - Manage workflows and runs, view project audit logs'
                }
              />
            </SelectItem>
            <SelectItem value="developer">
              <I18nText text={'Developer - DAG CRUD and execution'} />
            </SelectItem>
            <SelectItem value="operator">
              <I18nText text={'Operator - DAG execution only'} />
            </SelectItem>
            <SelectItem value="viewer">
              <I18nText text={'Viewer - Read-only access'} />
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <WorkspaceAccessEditor
        value={value.workspaceAccess}
        onChange={(next) =>
          onChange({
            ...value,
            workspaceAccess: next,
            role: next.all ? value.role : UserRole.viewer,
          })
        }
        workspaces={appBarContext.workspaces ?? []}
      />
    </>
  );
}

const SURFACE_OPTIONS = [
  { value: APIKeyAllowedSurfaces.rest_api, label: 'REST API' },
  { value: APIKeyAllowedSurfaces.mcp, label: 'MCP' },
  { value: APIKeyAllowedSurfaces.a2a, label: 'A2A' },
] as const;

/** The short name of a surface in a list of keys. */
export function surfaceLabel(surface: string): string {
  if (surface === 'rest_api') return 'REST';
  if (surface === 'mcp') return 'MCP';
  if (surface === 'a2a') return 'A2A';
  return surface;
}

/** Edits the surfaces where a key is accepted. */
export function SurfaceFields({
  value,
  onChange,
}: {
  value: APIKeyAllowedSurfaces[];
  onChange: (next: APIKeyAllowedSurfaces[]) => void;
}) {
  const toggle = (surface: APIKeyAllowedSurfaces, checked: boolean) =>
    onChange(
      checked
        ? value.includes(surface)
          ? value
          : [...value, surface]
        : value.filter((item) => item !== surface)
    );
  return (
    <div className="space-y-2">
      <Label>
        <I18nText text={'Accepted Surfaces'} />
      </Label>
      <div className="grid grid-cols-3 gap-1.5">
        {SURFACE_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex min-w-0 cursor-pointer flex-wrap items-center gap-1.5 rounded-md border border-border p-2 text-xs has-[[data-state=checked]]:border-foreground/50 has-[[data-state=checked]]:bg-muted/50"
          >
            <Checkbox
              checked={value.includes(option.value)}
              onCheckedChange={(checked) =>
                toggle(option.value, checked === true)
              }
            />
            <span>
              <I18nText text={option.label} />
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Shows the secret of a key just created, the only time it is shown, with
 * the MCP setup prompt when the key works with MCP on the local server, and
 * a warning about the request that created it, if any.
 */
export function CreatedKeyDialog({
  secret,
  surfaces,
  warning,
  onDone,
}: {
  secret: string;
  surfaces: APIKeyAllowedSurfaces[];
  warning?: string;
  onDone: () => void;
}) {
  const config = useConfig();
  const { ts } = useI18n();
  const appBarContext = useContext(AppBarContext);
  const [revealed, setRevealed] = useState(false);
  const keyCopy = useCopyFeedback();
  const promptCopy = useCopyFeedback();
  const remoteNode = appBarContext.selectedRemoteNode || 'local';
  const canSetUpMCP =
    remoteNode === 'local' && surfaces.includes(APIKeyAllowedSurfaces.mcp);

  return (
    <Dialog open onOpenChange={() => onDone()}>
      <DialogContent
        className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl p-4 sm:max-w-md sm:p-6"
        hideCloseButton
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            <I18nText text={'API Key Created'} />
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {warning && (
            <div
              role="alert"
              className="p-3 text-sm text-destructive bg-destructive/10 rounded-md"
            >
              <I18nText text={warning} />
            </div>
          )}
          <div className="p-3 bg-muted/50 border border-border rounded-md">
            <p className="text-sm text-foreground">
              <I18nText
                text={"Copy this key now. You won't be able to see it again!"}
              />
            </p>
          </div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 p-2 text-xs bg-muted rounded-md break-all font-mono">
              {revealed ? secret : '••••••••••••••••'}
            </code>
            <Button
              variant="outline"
              size="icon"
              data-testid="key-reveal"
              aria-label={ts(revealed ? 'Hide API key' : 'Show API key')}
              onClick={() => setRevealed(!revealed)}
            >
              {revealed ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={ts(keyCopy.copied ? 'Copied' : 'Copy')}
              onClick={() => void keyCopy.copy(secret)}
            >
              {keyCopy.copied ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          </div>
          {canSetUpMCP && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">
                {ts(
                  'The MCP setup prompt contains this key. Share it only with a trusted client.'
                )}
              </p>
              <Button
                variant="outline"
                className="w-full h-auto whitespace-normal"
                aria-live="polite"
                onClick={() =>
                  void promptCopy.copy(
                    buildMCPSetupPrompt(
                      buildMCPServerURL(config.basePath),
                      secret
                    )
                  )
                }
              >
                {promptCopy.copied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {promptCopy.copied ? (
                  <I18nText text={'Copied'} />
                ) : (
                  <I18nText text={'Copy MCP setup prompt'} />
                )}
              </Button>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onDone}>
            <I18nText text={'Done'} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
