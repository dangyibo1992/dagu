# CloudTools credentials as secrets

The `cloudtools` secret provider reads cloud account credentials from a
CloudTools endpoint and injects them into a DAG's environment. The DAG names
only the account and the credential it wants. The endpoint's address and the
token for it belong to the administrator who runs Dagu, so a workflow cannot
point the provider at another endpoint.

## V2 · Workload OIDC

In **Administration → Identity and integrations → CloudTools → V2**,
enter the HTTPS service origin, for example `https://cloudtools.example.org`.
Opening this tab loads roles for the saved, enabled service. Use the refresh
button to try an edited address or reload the list. Discovery does not issue
credentials. Copy a role's YAML example to use it in a workflow.

**V1** keeps its own batch endpoint and token. Both versions can be
enabled together. Switching tabs keeps unsaved edits. Save, discard and
delete apply only to the active version. **Single sign-on (OIDC)** controls
user sign-in separately.

Mount a projected Kubernetes service account token at
`/var/run/dagu-cloudtools/token` in each Dagu process that resolves credentials
or lists roles. Match the issuer, audience and service account subject to the
trust configured in CloudTools. For example, a Pod using service account
`dagu-cloudtools` in namespace `dagu` has subject
`system:serviceaccount:dagu:dagu-cloudtools`. The following Pod spec excerpt
uses the audience `dagu`.

```yaml
serviceAccountName: dagu-cloudtools
automountServiceAccountToken: false
containers:
  - name: dagu
    volumeMounts:
      - name: cloudtools-oidc
        mountPath: /var/run/dagu-cloudtools
        readOnly: true
volumes:
  - name: cloudtools-oidc
    projected:
      defaultMode: 288
      sources:
        - serviceAccountToken:
            audience: dagu
            expirationSeconds: 3600
            path: token
```

Choose a literal role ID in the DAG.

```yaml
cloudtools:
  role: RoleReadOnlyAll
secrets:
  - name: CLOUD
    provider: cloudtools
    key: team-a-production
steps:
  - name: check
    run: test -n "$CLOUD"
```

Set the role once in `cloudtools.role`. A workflow override also applies
to credentials and steps inherited from the base configuration. Always
use `provider: cloudtools`. The internal provider name `cloudtools_oidc` and
per-secret `options.role` are rejected in workflow YAML.

The role applies to named and tag-based secrets and to `with.cloudtools`
on Kubernetes steps. Local sub-DAGs in the same YAML inherit it unless they
declare their own role. Separate DAG files declare their own authentication.
Without a role declaration the existing batch integration continues to apply.
A failed OIDC request never retries with the batch token.

Dagu reopens the projected token on each request. Role discovery uses
`GET /api/sts/available-roles/`. Credential requests use
`POST /api/sts/assume-role-with-oidc/`; the service checks the requested role
and accounts at issuance. The output includes `ak`, `sk`, `securityToken` and
`expiresAt` (Unix milliseconds as a string). `accountId` is included only when
the service returns it. Insufficient remaining lifetime fails the step before
the Job starts. The batch endpoint's force-refresh option is unavailable on
this STS route.

All workflows sharing this identity can request any trusted role. Only allow
trusted authors to edit workflows. Local commands running as Dagu can read its
mounted token. Limit the roles and accounts trusted by CloudTools accordingly.

## V1 · Batch API token

Use **Administration → Identity and integrations → CloudTools → V1**
to save the full batch credentials URL and token. Alternatively, set two
environment variables on the Dagu process, for example in the
systemd unit or container of the server, scheduler, and each worker that
runs DAGs with `cloudtools` secrets:

| Variable | Value |
| --- | --- |
| `DAGU_CLOUDTOOLS_URL` | The HTTPS endpoint that serves credentials, such as `https://cloudtools.example.org/api/credentials`. |
| `DAGU_CLOUDTOOLS_TOKEN_FILE` | A file that holds the bearer token for the endpoint, on one line. |

Managed settings take precedence over the process environment. A DAG's
`env:` block, a `.env` file, and a secret's `options` cannot change them.

- The endpoint must use `https`. A user info part, a query, or a fragment is
  rejected.
- Keep the token file readable by the Dagu service account only. The provider
  reads the file for every request, so a rotated token takes effect without a
  restart.
- The endpoint must present a certificate that the host trusts. Dagu verifies
  it with the system's root certificates and never follows a redirect.

## Use in a DAG

Each secret names an account in `key` and selects one credential in
`options.field`. A DAG that needs the three parts of a temporary cloud
credential lists three secrets for the same account:

```yaml
secrets:
  - name: CLOUD_ACCESS_KEY_ID
    provider: cloudtools
    key: team-a-production
    options:
      field: ak
  - name: CLOUD_SECRET_ACCESS_KEY
    provider: cloudtools
    key: team-a-production
    options:
      field: sk
  - name: CLOUD_SESSION_TOKEN
    provider: cloudtools
    key: team-a-production
    options:
      field: securityToken
steps:
  - name: list buckets
    command: cloud-tool --access-key "$CLOUD_ACCESS_KEY_ID" --secret-key "$CLOUD_SECRET_ACCESS_KEY" --session-token "$CLOUD_SESSION_TOKEN" ls
```

For named accounts, `field` is the only option. Without it, the secret's value is every
credential of the account as one JSON object, with its keys sorted, such as
`{"ak":"...","securityToken":"...","sk":"..."}`.

Each top-level secret is resolved before any step runs and its value is masked
in logs and stored run status, like every other secret. A run that fails to
resolve a secret fails before any step starts.

## Tag selection and Kubernetes Jobs

For temporary credentials, set `key` to a tag value and specify
`options: {tag: credential-purpose, platform: aws, min_ttl_seconds: "3480"}`.
The provider queries each distinct selector separately and requires exactly one
account with a session token and expiry. It retries once with forceRefresh on
short lifetime. The JSON includes name, platform and expiresAt (Unix milliseconds
as a string). Use field to select one value.

For a Kubernetes step, use this block inside `with` to resolve at Job creation.

```yaml
active_deadline: 3600
cleanup_policy: delete
cloudtools:
  tag: credential-purpose
  key: golden-image-build
  platform: aws
  min_ttl_seconds: 3480
  reserve_seconds: 300
```

Dagu creates the Job suspended, creates an immutable Secret owned by the Job
and patches the Job to start it. The dispatcher needs create on secrets and
patch on jobs. The container receives DAGU_CLOUD_CREDENTIALS and
DAGU_CLOUD_JOB_SECONDS. With a reserve, the effective deadline is the smaller
of active_deadline and remaining lifetime minus the reserve. Without a reserve,
min_ttl_seconds must exceed active_deadline. Job deletion also collects its
Secret. No mid-run credential rotation is performed.

## Requests

For named accounts Dagu sends one `POST` request per run to the endpoint, whatever the number of
named `cloudtools` secrets the DAG lists. The request carries each account once, in
the order of the DAG's secrets, so that all the values of a run come from one
snapshot:

```http
POST /api/credentials HTTP/1.1
Authorization: Bearer <token from DAGU_CLOUDTOOLS_TOKEN_FILE>
Content-Type: application/json

{"names":["team-a-production","team-a-staging"]}
```

The endpoint answers with one result per requested account. A credential that
an account does not have is left out:

```json
{
  "results": [
    {
      "name": "team-a-production",
      "credentials": {
        "ak": "...",
        "sk": "...",
        "securityToken": "..."
      }
    },
    {
      "name": "team-a-staging",
      "credentials": {
        "ak": "...",
        "sk": "..."
      }
    }
  ]
}
```

The endpoint decides which accounts the token may read. Dagu keeps no
credential between runs: every run asks the endpoint again.

A numeric `expiresAt` is checked as Unix milliseconds. Expired or malformed expiry values fail the run. Named references omit expiry metadata. Tagged references retain it for lifetime checks.

## Errors

Resolution failures stop the run before the first step for top-level secrets or before Job creation for step credentials. Examples include the following conditions.

- finds `DAGU_CLOUDTOOLS_URL` unset or not an HTTPS URL without user info, a
  query, or a fragment;
- finds `DAGU_CLOUDTOOLS_TOKEN_FILE` unset, or the file missing, empty, or
  holding more than one line;
- reads a secret with an empty `key`, invalid selector or unsupported option;
- receives a redirect, any status other than `2xx`, a body over 1 MiB, or a
  body that is not the JSON above;
- receives no result, two results, or an empty selected credential or empty credential object for an account it
  asked for, or a result for an account it did not ask for.

A request ends after 10 seconds. An error may name the endpoint's address, an
account, or the response status. It never includes the token or a credential.
