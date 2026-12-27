import { render, screen } from '@testing-library/react';
import userEvent from '@/test/userEvent';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ConfigContext, type Config } from '@/contexts/ConfigContext';

const { isAdmin, client } = vi.hoisted(() => ({
  isAdmin: vi.fn(() => true),
  client: { GET: vi.fn(), POST: vi.fn() },
}));
vi.mock('@/contexts/AuthContext', () => ({ useIsAdmin: isAdmin }));
vi.mock('@/hooks/api', () => ({ useClient: () => client }));

const updateConfig = {
  version: '2.0.0',
  updateAvailable: true,
  latestVersion: 'v2.1.0',
  upgradeCommand: 'dagu upgrade',
  installMethod: 'binary',
  restartRequired: false,
  restartCommand: '',
  restartStopsRuns: false,
  restartCanKeepRuns: false,
  webUpgradeAvailable: false,
} satisfies Partial<Config>;

// The banner reads only the update fields, so the rest of Config is omitted.
function renderBanner(overrides: Partial<Config> = {}) {
  const config = { ...updateConfig, ...overrides } as Config;
  return render(
    <ConfigContext.Provider value={config}>
      <UpdateBanner />
    </ConfigContext.Provider>
  );
}

describe('UpdateBanner', () => {
  beforeEach(() => {
    localStorage.clear();
    isAdmin.mockReturnValue(true);
    client.GET.mockReset();
    client.POST.mockReset();
  });

  // Only administrators see a local restart instruction.
  it('renders nothing for a user who is not an administrator', () => {
    isAdmin.mockReturnValue(false);
    const { container } = renderBanner({ restartRequired: true });

    expect(container).toBeEmptyDOMElement();
  });

  // A stale server template can still contain the upstream release or a
  // package-manager command. This fork must never offer either one.
  it.each([
    'binary',
    'desktop',
    'managed-copy',
    'container',
    'apt',
    'dnf',
    'homebrew',
    'snap',
    'go install',
    'unknown',
  ] as const)('ignores cached release offers on %s', (installMethod) => {
    const { container } = renderBanner({ installMethod });
    expect(container).toBeEmptyDOMElement();
    expect(client.GET).not.toHaveBeenCalled();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it('does not offer self-upgrade even if an old server enables it', () => {
    const { container } = renderBanner({ webUpgradeAvailable: true });
    expect(container).toBeEmptyDOMElement();
    expect(client.GET).not.toHaveBeenCalled();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it('does not offer the desktop updater through the native bridge', () => {
    const updateApp = vi.fn();
    window.daguDesktop = {
      openEventSource: vi.fn(),
      openWebSocket: vi.fn(),
      updateApp,
    } as unknown as NonNullable<typeof window.daguDesktop>;
    try {
      const { container } = renderBanner({ installMethod: 'desktop' });
      expect(container).toBeEmptyDOMElement();
      expect(updateApp).not.toHaveBeenCalled();
    } finally {
      delete window.daguDesktop;
    }
  });

  it('renders nothing when Dagu is up to date', () => {
    const { container } = renderBanner({ updateAvailable: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('asks for a restart once a new binary is installed', () => {
    renderBanner({
      restartRequired: true,
      restartCommand: 'sudo systemctl restart dagu',
    });

    expect(
      screen.getByText(/A new Dagu binary is installed/)
    ).toBeInTheDocument();
    expect(screen.getByText('sudo systemctl restart dagu')).toBeInTheDocument();
    expect(screen.queryByText('dagu upgrade')).not.toBeInTheDocument();
    expect(screen.queryByText(/ends runs in progress/)).not.toBeInTheDocument();
  });

  it('warns when restarting ends runs without sending users to the upstream upgrade guide', () => {
    renderBanner({
      restartRequired: true,
      restartCommand: 'sudo systemctl restart dagu',
      restartStopsRuns: true,
      restartCanKeepRuns: true,
    });

    expect(
      screen.getByText(/The restart also ends runs in progress/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('warns without a link when the service cannot keep runs', () => {
    renderBanner({
      restartRequired: true,
      restartCommand: 'Restart-Service Dagu',
      restartStopsRuns: true,
    });

    expect(
      screen.getByText(/The restart also ends runs in progress/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Keep them running' })
    ).not.toBeInTheDocument();
  });

  it('asks for a restart without a command when no service is known', () => {
    renderBanner({ updateAvailable: false, restartRequired: true });

    expect(
      screen.getByText(
        'A new Dagu binary is installed. Restart Dagu to use it.'
      )
    ).toBeInTheDocument();
  });

  it('dismisses the local restart notice only for the current version', async () => {
    const user = userEvent.setup();
    const { unmount } = renderBanner({ restartRequired: true });
    await user.click(
      screen.getByRole('button', { name: 'Dismiss update notification' })
    );
    expect(screen.queryByText(/A new Dagu binary/)).not.toBeInTheDocument();
    unmount();

    const next = renderBanner({ restartRequired: true });
    expect(next.container).toBeEmptyDOMElement();
    next.unmount();

    renderBanner({ version: '2.1.0', restartRequired: true });
    expect(screen.getByText(/A new Dagu binary/)).toBeInTheDocument();
  });
});
