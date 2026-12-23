// SPDX-License-Identifier: GPL-3.0-or-later
import React from 'react';
import { getAuthHeaders } from '@/lib/authHeaders';
import { useConfig } from '@/contexts/ConfigContext';
import { Button } from '@/components/ui/button';
import Title from '@/components/ui/title';

type Account = { id: string; username: string; disabled: boolean };
export default function SSOUsers() {
  const config = useConfig();
  const [users, setUsers] = React.useState<Account[]>([]);
  const [busy, setBusy] = React.useState(true);
  const [error, setError] = React.useState(false);
  const load = React.useCallback(
    async (target?: Account) => {
      setBusy(true);
      setError(false);
      try {
        const r = await fetch(config.basePath + '/ops-settings/users', {
          method: target ? 'PUT' : 'GET',
          headers: getAuthHeaders(),
          body: target
            ? JSON.stringify({ id: target.id, disabled: !target.disabled })
            : undefined,
        });
        if (!r.ok) throw new Error();
        setUsers(await r.json());
      } catch {
        setError(true);
      } finally {
        setBusy(false);
      }
    },
    [config.basePath]
  );
  React.useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="max-w-3xl space-y-4">
      <Title>SSO users</Title>
      <p className="text-sm text-muted-foreground">
        Enable or disable other non-administrator SSO accounts. Disabling an
        account ends its sessions.
      </p>
      {error && <p role="alert">Could not access or update SSO accounts.</p>}
      {!busy && !error && !users.length && <p>No eligible accounts.</p>}
      {users.map((u) => (
        <div
          key={u.id}
          className="flex items-center justify-between rounded border p-3"
        >
          <span>
            {u.username} · {u.disabled ? 'Disabled' : 'Active'}
          </span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  (u.disabled ? 'Enable ' : 'Disable ') + u.username + '?'
                )
              )
                void load(u);
            }}
          >
            {u.disabled ? 'Enable' : 'Disable'}
          </Button>
        </div>
      ))}
    </div>
  );
}
