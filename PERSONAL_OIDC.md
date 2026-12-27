# OpenID Connect sign-in and role assignments

This fork adds an optional login button to the built-in sign-in page. It supports one HTTPS issuer, including a Keycloak realm. See [Operations settings](docs/automation/operations-settings.md) for role assignments and automatic account creation. The legacy explicit binding example below continues to work.

## Configure

1. Build this branch with `make build`. Run Dagu behind HTTPS with `auth.mode: builtin`. Complete local setup first and keep a separate local recovery account.
2. Create a confidential OpenID Connect client with the authorization code flow and PKCE S256. In Keycloak enable Client authentication and Standard flow. Register the exact callback URL below, including any Dagu base path. Do not use a wildcard.
3. Get the issuer's verified `sub` for this client and the corresponding existing local Dagu account ID (the user record's `id` field). Each mapping permits signing in as that account, with **all its existing permissions**. Community accounts may have administrative access. Never bind by email or username.
4. Store a JSON file outside Git and the workflow tree. Mount it as a read-only secret and set `DAGU_PERSONAL_OIDC_FILE` to its absolute path on the web server. Keep untrusted workflows on separate workers without this mount. A process running as the server user on the same host can read that user's files.
5. Restart the server. Choose **OpenID Connect** on the sign-in page. Verify that an unmapped identity fails and that local sign-in still works.

Example for a server mounted at the root of its domain

```json
{
  "issuer": "https://id.example.org/realms/example",
  "client_id": "dagu-local",
  "client_secret": "replace-at-deployment",
  "redirect_uri": "https://workflows.example.org/personal-oidc/callback",
  "accounts": {
    "provider-subject-for-this-client": "existing-dagu-user-id"
  }
}
```

For a base path of `/ops`, register and configure `https://workflows.example.org/ops/personal-oidc/callback`. Use the issuer exactly as returned by discovery. The client requests `openid` and `profile`. The app uses its existing local session lifetime. Logging out of Dagu does not sign out of the identity provider. Removing a binding or revoking upstream access does not invalidate previously issued local sessions.

The file is read at startup. An invalid file fails startup. An unreachable provider only affects the OIDC flow. To disable this integration, remove the environment variable and restart. No database migration is required.

## Restrict sign-in to groups

Add `allowedGroups` to admit only identities whose ID token carries a `groups` claim that is an array of strings containing one of the listed values. Matching is exact and case sensitive. When `allowedGroups` is set, an identity whose token lacks the claim, holds it in another shape, or shares no value with the list is rejected, even when it is listed in `accounts`. Group membership never admits an account that `accounts` does not list and never changes an account's local role. Leave `allowedGroups` out to admit every listed account, as before. A blank value or an empty list makes the server refuse to start.

```json
{
  "issuer": "https://id.example.org/realms/example",
  "client_id": "dagu-local",
  "client_secret": "replace-at-deployment",
  "redirect_uri": "https://workflows.example.org/personal-oidc/callback",
  "allowedGroups": ["/dagu-admins"],
  "accounts": {
    "provider-subject-for-this-client": "existing-dagu-user-id"
  }
}
```

Dagu reads groups from the verified ID token only and never calls the userinfo endpoint, so the identity provider must place the groups in the ID token itself. After restarting, verify that a member of a listed group can sign in and that a member of another group cannot.

### Keycloak

Keycloak adds groups to tokens only through a mapper. In the admin console, open **Clients**, select the Dagu client, open the **Client scopes** tab, and select the `<client>-dedicated` scope. Choose **Add predefined mapper** and add **Group Membership**. Keep **Full group path** and **Add to ID token** switched on. You can switch **Add to access token** and **Add to userinfo** off, because Dagu does not read them. The claim then holds full group paths such as `/dagu-admins`, so copy each path into `allowedGroups` exactly as issued, with its leading slash and the same case. To preview the claim for a user, open the **Evaluate** tab under **Client scopes** and select the user.

## Checks

```sh
go test ./internal/service/frontend/auth ./internal/service/frontend
cd ui
pnpm install --frozen-lockfile
pnpm test src/pages/__tests__/login.test.tsx
pnpm typecheck
pnpm build
```
