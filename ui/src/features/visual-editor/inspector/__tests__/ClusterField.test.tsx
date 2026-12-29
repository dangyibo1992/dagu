// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { chooseOption } from '@/test/chooseOption';
import { ConnectionProviderName, ConnectionStatus } from '@/api/v1/schema';
import { connectionHint } from '@/features/dags/components/dag-editor/__tests__/connectionHint';
import { buildUiSchema } from '../widgets';
import { renderInspectorForm } from './formHarness';

const pattern = '^[a-z0-9][a-z0-9-]{0,62}$';
const str = { type: 'string' };
const schema = {
  type: 'object',
  properties: {
    connection: { ...str, pattern },
    namespace: str,
    context: str,
    kubeconfig: str,
    image: str,
  },
};
const cluster = (name: string, disabled = false) =>
  connectionHint({
    name,
    provider: ConnectionProviderName.kubernetes,
    status: ConnectionStatus.connected,
    tools: { state: 'none' },
    kubernetes: {
      mode: 'kubeconfig',
      defaultNamespace: 'build',
      allowedNamespaces: ['qa'],
      disabled,
      id: name,
      server: 'https://cluster.example',
      context: 'ci',
      contexts: [],
    },
  });

it.each(['k8s.run', 'kubernetes.run'])(
  'restricts %s to usable connections and permitted namespaces',
  async (action) => {
    const data = { image: 'alpine:3.22', connection: 'ci' };
    const form = renderInspectorForm(schema, data, {
      uiSchema: buildUiSchema(schema, pattern, action),
      connections: {
        state: 'ready',
        workspace: 'ops',
        list: [cluster('ci'), cluster('disabled', true)],
        refresh: vi.fn(),
        readTools: vi.fn(),
      },
    });
    const connection = screen.getByRole('combobox', {
      name: 'Cluster connection',
    });
    fireEvent.click(connection);
    const active = await screen.findByRole('option', { name: /^ci/ });
    expect(screen.queryByRole('option', { name: /disabled/ })).toBeNull();
    fireEvent.click(active);
    expect(screen.getByText('https://cluster.example')).toBeInTheDocument();
    const ns = screen.getByRole('combobox', { name: 'Namespace' });
    await chooseOption(ns, 'qa');
    expect(form.onChange).toHaveBeenLastCalledWith({
      ...data,
      namespace: 'qa',
    });
    form.setFormData({ ...data, namespace: 'prod' });
    expect(screen.getByText('Namespace not permitted')).toBeInTheDocument();
    form.setFormData({ image: data.image, context: 'legacy' });
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.getByLabelText('Cluster context')).toHaveValue('legacy');
  }
);
