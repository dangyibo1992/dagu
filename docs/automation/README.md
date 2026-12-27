# Automation on a single Dagu instance

The [capability matrix](capabilities.md) describes the starting point. This branch adds the following options.

| Component | Intended use | Boundary |
| --- | --- | --- |
| [Fork releases](fork-releases.md) | Deploy a reviewed build and plan rollback | Manual deployment only. The original release feed is disabled. |
| [Project safeguards](project-safeguards.md) | Resolve access, Git and review conflicts | Includes retry behavior and the limits of credential masking. |
| [Operations settings](operations-settings.md) | Configure integrations and inspect recent changes from Settings | One server writer, trusted workflows and a separate mounted encryption key. |
| [Step progress](step-progress.md) | Follow phases reported by a long-running program and review past attempts | Local commands and Kubernetes Jobs launched by the local runner. Phase reports are informational. |
| [Personal OIDC](../../PERSONAL_OIDC.md) | Require an exact match in a verified groups claim in addition to a subject binding | Optional user and group rules create accounts for matching identities. |
| [CloudTools](cloudtools.md) | Fetch a batch of direct secret references once per resolution | Set the admin endpoint and token file on the worker. Prefer individual fields. |
| [Vault AppRole](vault-approle.md) | Log in to read a KV v2 field | Use short-lived, narrowly scoped roles. Each resolution can consume a Secret ID use. |
| [Git publication](git-publish.md) | Publish a local, pinned commit with atomic version switching | Provide a trusted, single writer and mount the output read-only for Dagu. YAML validation does not verify command safety. |
| [Traffic forecast](traffic.md) | Read a fresh usage snapshot and emit a recommendation | No cloud API calls, order creation, payment, durable deduplication or approval workflow. |

Build Dagu with the existing UI build process. Build the two companion binaries separately.

```sh
go build -o ./bin/dagpublish ./cmd/dagpublish
go build -o ./bin/trafficcheck ./cmd/trafficcheck
```

Only trusted workflow authors should have access to an instance that runs commands with credentials. A read-only Git mount restricts file changes but does not isolate processes from mounted secrets. Keep secrets outside the Git checkout and the published directory. Test the identity provider and both secret backends in a nonproduction deployment before enabling them.
