// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import useSWR from 'swr';

import { useConfig } from '@/contexts/ConfigContext';
import { useRequestProject } from '@/contexts/ProjectContext';
import { useRemoteNode } from '@/contexts/RemoteNodeContext';
import { getSessionHeaders } from '@/lib/authHeaders';

/** A README.md served from the folder next to a workflow's YAML file. */
export type WorkflowReadme = {
  /** README path relative to the same root as the workflow file name. */
  path: string;
  content: string;
};

export type ReadmeUnavailableReason = 'missing' | 'forbidden' | 'error';

/** A README that cannot be shown, with the server-classified reason. */
export class WorkflowReadmeUnavailable extends Error {
  readonly reason: ReadmeUnavailableReason;

  constructor(reason: ReadmeUnavailableReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

type ReadmeKey = [
  apiURL: string,
  fileName: string,
  remoteNode: string,
  project: string,
];

/**
 * Fetches the README of the folder next to the workflow YAML. The server
 * resolves the sibling README.md from the workflow's real relative file
 * name; the client never guesses a path.
 */
export async function fetchWorkflowReadme([
  apiURL,
  fileName,
  remoteNode,
  project,
]: ReadmeKey): Promise<WorkflowReadme> {
  const params = new URLSearchParams({ remoteNode });
  if (project) params.set('project', project);
  let response: Response;
  try {
    response = await fetch(
      `${apiURL}/dags/${encodeURIComponent(fileName)}/readme?${params.toString()}`,
      { headers: getSessionHeaders() }
    );
  } catch (error: unknown) {
    throw new WorkflowReadmeUnavailable(
      'error',
      error instanceof Error ? error.message : 'Network error'
    );
  }
  if (response.status === 404) {
    throw new WorkflowReadmeUnavailable('missing', 'No README');
  }
  if (response.status === 403) {
    throw new WorkflowReadmeUnavailable(
      'forbidden',
      'Not allowed to read this README'
    );
  }
  if (!response.ok) {
    throw new WorkflowReadmeUnavailable(
      'error',
      `Request failed with status ${response.status}`
    );
  }
  try {
    const data = (await response.json()) as { path?: string; content?: string };
    if (!data.content || !data.path) {
      throw new WorkflowReadmeUnavailable('error', 'Malformed README response');
    }
    return { path: data.path, content: data.content };
  } catch (error: unknown) {
    if (error instanceof WorkflowReadmeUnavailable) throw error;
    throw new WorkflowReadmeUnavailable('error', 'Malformed README response');
  }
}

export type WorkflowReadmeState = {
  readme: WorkflowReadme | null;
  loading: boolean;
  unavailable: ReadmeUnavailableReason | null;
  reload: () => void;
};

/**
 * Reads the workflow README only while `enabled` is true, so the request
 * happens when the reader opens the section, not on page load. State is
 * keyed by the file name, remote node and project, so switching any of
 * them refetches. A missing or forbidden README never throws into the
 * run details; it is reported through `unavailable`.
 */
export function useDAGReadme(
  fileName: string,
  { enabled = true }: { enabled?: boolean } = {}
): WorkflowReadmeState {
  const config = useConfig();
  const remoteNode = useRemoteNode();
  const project = useRequestProject();

  const key =
    enabled && fileName
      ? ([config.apiURL, fileName, remoteNode, project ?? ''] as ReadmeKey)
      : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<
    WorkflowReadme,
    WorkflowReadmeUnavailable
  >(key, fetchWorkflowReadme, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
    dedupingInterval: 0,
  });

  const unavailable =
    error instanceof WorkflowReadmeUnavailable ? error.reason : null;
  // A cached README is only shown once the current scope has revalidated:
  // access may have been revoked since it was cached.
  const readme = key && !error && !isValidating ? (data ?? null) : null;

  return {
    readme,
    loading:
      Boolean(key) && !unavailable && !readme && (isLoading || isValidating),
    unavailable,
    reload: () => {
      void mutate();
    },
  };
}
