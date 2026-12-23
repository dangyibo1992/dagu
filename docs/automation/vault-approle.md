# Vault AppRole secrets

The `vault_approle` secret provider reads one field of a HashiCorp Vault
KV v2 secret into a step's environment. It is separate from the `vault`
provider and is meant for deployments where an administrator, not a DAG
author, controls how Dagu reaches Vault.

## Configuration

The provider takes its settings from three `DAGU_VAULT_*` environment
variables of the Dagu process. It does not read the `VAULT_*` variables or
the `secrets.vault` settings, and it rejects every secret option other than
`field`.

| Variable | Required | Description |
|---|---|---|
| `DAGU_VAULT_ADDR` | yes | The `https://` origin of the Vault cluster, such as `https://vault.example.com:8200`. A path, query, fragment, or embedded credential is rejected. |
| `DAGU_VAULT_ROLE_ID_FILE` | yes | A file holding the AppRole role ID. |
| `DAGU_VAULT_SECRET_ID_FILE` | yes | A file holding the AppRole secret ID. |

A credential file holds one value of at most 64 KiB. Surrounding
whitespace, including a trailing newline, is trimmed.

## DAG usage

```yaml
secrets:
  - name: DB_PASSWORD
    provider: vault_approle
    key: secret/data/my-app # KV v2 data path: <mount>/data/<name>
    options:
      field: password # the field of the secret to read

steps:
  - name: migrate
    command: db-migrate --password-env DB_PASSWORD
```

- `key` is the full KV v2 data path, `<mount>/data/<name>`. Its second
  segment must be `data`, so metadata paths and every other Vault path are
  rejected. No segment may be empty, `.`, or `..`.
- `options.field` is required and names the field to return. The field must
  hold a string, number, or boolean. A number or boolean is returned as
  written.
- `field` is the only option. In particular, `vault_address`, `vault_token`,
  and the other options of the `vault` provider are errors.

As with every provider, Dagu resolves all secrets before the first step
runs, and a secret that fails to resolve fails the run before any step
starts.

## How it works

Each time Dagu resolves secrets, which is once per run, the provider:

1. Reads the role ID and secret ID from their files.
2. Sends `POST <DAGU_VAULT_ADDR>/v1/auth/approle/login` with the credentials.
3. Sends `GET <DAGU_VAULT_ADDR>/v1/<key>` with the client token that Vault
   returned.
4. Returns the value of the field.

## Security properties

- **The address is fixed.** Every request goes to `DAGU_VAULT_ADDR` over
  HTTPS with TLS 1.2 or later and the system trust store. A DAG cannot
  change the address, the credentials, or the trust store.
- **Redirects are refused.** A 3xx response is an error. The credentials and
  the token are never forwarded to another host.
- **Nothing is cached.** The provider keeps no token, connection, or value
  between resolutions and writes nothing to disk.
- **Work is bounded.** A resolution times out after 30 seconds, and a Vault
  response may be at most 1 MiB.
- **Errors are sanitized.** An error names the path, the field, and Vault's
  HTTP status. It omits upstream error text and never includes a role ID, secret ID, client token, or
  secret value.

The AppRole's policy needs `read` access only to the KV v2 data paths that
DAGs use, for example `secret/data/*`.

## Limitations

- Only KV v2 secrets are supported. KV v1 and other secret engines are
  rejected.
- The AppRole auth method must be mounted at `auth/approle`. A custom auth
  mount path is not supported.
- The CA that signed the Vault certificate must be in the system trust store
  of the Dagu process. There is no setting for a CA file or a client
  certificate.
- Every run logs in again, because nothing is cached. Give the role a
  `token_num_uses` quota and a `token_ttl` that allow one login per secret
  per run.
- A field that holds `null`, an array, or an object cannot be read. Store
  such data in separate fields.
- An access check cannot verify the secret without reading its value, so
  Dagu refuses access checks for `vault_approle`, as it does for `vault`.
- The standard Go proxy variables, such as `HTTPS_PROXY`, apply to the
  requests.
