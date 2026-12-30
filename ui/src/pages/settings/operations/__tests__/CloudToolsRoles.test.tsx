// SPDX-License-Identifier: GPL-3.0-or-later
import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '@/lib/clipboard';
import userEvent from '@/test/userEvent';
import { CloudToolsRoles } from '../CloudToolsRoles';

vi.mock('@/lib/authHeaders', () => ({
  getAuthHeaders: () => ({ 'X-Test-Session': 'test-session' }),
}));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn() }));

const props = {
  basePath: '/base',
  revision: 9,
  url: 'https://cloud.example.test',
  enabled: true,
  autoLoad: true,
  disabled: false,
  onStale: vi.fn(),
};
const role = {
  id: 'RoleReadOnly',
  name: 'Read only',
  description: 'View resources',
  maxDurationSeconds: 3600,
};
const request = vi.fn<typeof fetch>();
const refresh = () => screen.getByRole('button', { name: 'Refresh' });
const reply = (roles: unknown[]) => new Response(JSON.stringify({ roles }));

beforeEach(() => {
  vi.stubGlobal('fetch', request);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('CloudToolsRoles', () => {
  it('auto-loads just once under StrictMode with only the OIDC draft', async () => {
    request.mockResolvedValueOnce(reply([role]));
    const { rerender } = render(
      <StrictMode>
        <CloudToolsRoles {...props} />
      </StrictMode>
    );
    expect(await screen.findByText(role.id)).toBeVisible();
    expect(screen.getByText(role.name)).toBeVisible();
    expect(screen.getByText(role.description)).toBeVisible();
    expect(screen.getByTitle('Maximum lifetime')).toHaveTextContent('1 hr');
    expect(refresh()).toHaveAttribute('title', 'Refresh roles');
    rerender(
      <StrictMode>
        <CloudToolsRoles {...props} onStale={vi.fn()} />
      </StrictMode>
    );
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      '/base/ops-settings/test',
      expect.objectContaining({
        method: 'POST',
        headers: { 'X-Test-Session': 'test-session' },
      })
    );
    expect(JSON.parse(request.mock.calls[0]?.[1]?.body as string)).toEqual({
      revision: 9,
      item: {
        kind: 'cloudtools_oidc',
        enabled: true,
        fields: { url: props.url },
        secrets: {},
      },
    });
  });

  it('only queries a draft on request without submitting the surrounding form', async () => {
    const submit = vi.fn((event) => event.preventDefault());
    request.mockResolvedValueOnce(reply([]));
    const draft = { ...props, autoLoad: false, enabled: false };
    const { rerender } = render(<CloudToolsRoles {...draft} url=" " />);
    expect(refresh()).toBeDisabled();
    rerender(
      <form onSubmit={submit}>
        <CloudToolsRoles {...draft} />
      </form>
    );
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(refresh());
    expect(await screen.findByText('No roles available.')).toBeVisible();
    expect(request).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
  });

  it('keeps the last successful list on a failed refresh for the same endpoint only', async () => {
    request
      .mockResolvedValueOnce(reply([role]))
      .mockRejectedValueOnce(new Error('internal detail'));
    const { rerender } = render(<CloudToolsRoles {...props} />);
    await screen.findByText(role.id);
    await userEvent.click(refresh());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Refresh failed. Showing previous results.'
    );
    expect(screen.getByText(role.id)).toBeVisible();
    expect(screen.queryByText(/internal detail/)).not.toBeInTheDocument();
    rerender(
      <CloudToolsRoles
        {...props}
        url="https://new.example.test"
        autoLoad={false}
      />
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(role.id)).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight discovery and ignores late results after a switch', async () => {
    let resolve!: (response: Response) => void;
    request.mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        })
    );
    request.mockResolvedValueOnce(reply([{ ...role, id: 'OtherRole' }]));
    const { rerender } = render(<CloudToolsRoles {...props} />);
    expect(await screen.findByText('Loading roles…')).toBeVisible();
    expect(refresh()).toBeDisabled();
    const signal = request.mock.calls[0]?.[1]?.signal;
    rerender(<CloudToolsRoles {...props} revision={10} />);
    expect(signal?.aborted).toBe(true);
    expect(await screen.findByText('OtherRole')).toBeVisible();
    await act(async () => resolve(reply([role])));
    expect(screen.queryByText(role.id)).not.toBeInTheDocument();
    expect(screen.getByText('OtherRole')).toBeVisible();
  });

  it('reports stale settings without issuing another automatic request', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 409 }));
    const { rerender } = render(<CloudToolsRoles {...props} disabled />);
    expect(refresh()).toBeDisabled();
    expect(request).not.toHaveBeenCalled();
    rerender(<CloudToolsRoles {...props} />);
    await waitFor(() => expect(props.onStale).toHaveBeenCalledOnce());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Settings changed. Reload before editing.'
    );
    expect(request).toHaveBeenCalledOnce();
  });

  it('rejects a malformed response without rendering unsafe data', async () => {
    request.mockResolvedValueOnce(reply([{ ...role, maxDurationSeconds: -1 }]));
    render(<CloudToolsRoles {...props} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid CloudTools role list.'
    );
    expect(screen.queryByText(role.id)).not.toBeInTheDocument();
  });

  it('copies a quoted YAML example without a permanent code block and reports both outcomes', async () => {
    const id = 'Team "A"';
    request.mockResolvedValueOnce(
      reply([{ ...role, id, name: id, description: undefined }])
    );
    vi.mocked(copyText)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    render(<CloudToolsRoles {...props} />);
    const button = await screen.findByRole('button', {
      name: `Copy usage example for ${id}`,
    });
    await userEvent.click(button);
    expect(copyText).toHaveBeenCalledWith(
      'cloudtools: { role: "Team \\"A\\"" }'
    );
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
    expect(screen.queryByText(/cloudtools:/)).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not copy the example.'
    );
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });
});
