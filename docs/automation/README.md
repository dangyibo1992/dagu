# Dagu operations guides

[Quick start](../../README.md) · [中文团队指南](team-guide.zh-CN.md) · [Change log](../../CHANGELOG.md) · [Workflow and CLI reference](../reference.md)

## First team deployment

1. Start with a disposable project. Set up [access](project-safeguards.md) and [encrypted settings](operations-settings.md) before adding credentials.
2. Configure the [project repository](git-repositories.md) and run a harmless workflow. Verify the definition and the commit recorded for that run.
3. Configure a [notification channel](feishu-channels.md) and an [approval](feishu.md) for one step. Check that an old decision cannot affect a new review.
4. Rehearse [safe recovery](safe-recovery.md) and [rollback](fork-releases.md) before enabling production schedules.

## Feature reference

| Component | Intended use | Boundary |
| --- | --- | --- |
| [Fork releases](fork-releases.md) | Deploy a reviewed build and plan rollback | Manual deployment only. The original release feed is disabled. |
| [Release verification](fork-release-tool.md) and [upgrade preflight](upgrade-preflight.md) | Check a package and inspect local data before switching versions | Stop writers and use matching backups for rollback. |
| [Approval center](approval-center-prd.md) | Review workflow steps and decisions in one place | Approval outcomes and execution status are tracked separately. |
| [Kubernetes connections](kubernetes-connections.md) | Bind Jobs to an approved cluster and namespace | Admin-managed credentials. Distributed workers resolve their own local identity. |
| [Shared calendars](local-calendars.md) | Maintain business days on a persistent volume | Only schedules that reference a calendar use its rules. |
| [Feishu approvals](feishu.md) | Route decisions to the intended project and review round | Configure each project explicitly for multi-project approvals. |
| [Safe recovery](safe-recovery.md) | Check a retry against the reviewed snapshot | Missing review evidence can require a new run. |
| [Version comparison](version-comparison.md) | Inspect definition and step differences | Commit identification depends on available publication evidence. |
| [Workflow reuse](workflow-reuse.md) | Start from a shared template or copy steps | Review generated YAML and credential references before enabling it. |
| [Action history](action-history.md) | Review workflow changes and decisions | Requires management access and retained events. |
| [Agent assistant](agent-assistant.md) | Prepare a workflow draft or a redacted request for an MCP client | The user chooses what to share. |
| [Distributed step progress](distributed-step-progress.md) | Track remote phases across a coordinator reconnect | Requires run leases and worker log storage. |
| [Project safeguards](project-safeguards.md) | Resolve access, Git and review conflicts | Includes retry behavior and the limits of credential masking. |
| [Operations settings](operations-settings.md) | Configure integrations and inspect recent changes from Settings | One server writer, trusted workflows and a separate mounted encryption key. |
| [Run results](run-results.md) | Inspect saved files, report formats and collected outputs together | Filters apply to loaded root runs with artifacts. Each run retains its own access checks. |
| [Step progress](step-progress.md) | Follow phases reported by a long-running program and review past attempts | Local commands and Kubernetes Jobs launched by the local runner. Phase reports are informational. |
| [Personal OIDC](../../PERSONAL_OIDC.md) | Require an exact match in a verified groups claim in addition to a subject binding | Optional user and group rules create accounts for matching identities. |
| [CloudTools](cloudtools.md) | Fetch a batch of direct secret references once per resolution | Set the admin endpoint and token file on the worker. Prefer individual fields. |
| [Vault AppRole](vault-approle.md) | Log in to read a KV v2 field | Use short-lived, narrowly scoped roles. Each resolution can consume a Secret ID use. |
| [Git repositories](git-repositories.md) | Set a repository per project and trace the commit used by a run | Use the web UI for non-default projects. Local edits may have no verified commit. |
| [Feishu and Lark channels](feishu-channels.md) | Configure notification destinations | Sending a test delivery contacts the saved destination. |
| [Huawei Cloud credentials](huaweicloud.md) | Test an account with a read-only request | Keep the account key in encrypted settings. |
| [Git publication](git-publish.md) | Publish a local, pinned commit with atomic version switching | Provide a trusted, single writer and mount the output read-only for Dagu. YAML validation does not verify command safety. |
| [Traffic forecast](traffic.md) | Read a fresh usage snapshot and emit a recommendation | No cloud API calls, order creation, payment, durable deduplication or approval workflow. |

## Development and verification

The [capability inventory](capabilities.md) records an earlier baseline. Use the guides above for current behavior. See the [frontend loading review](frontend-loading.md) for the boundaries between initial and optional UI modules. Build Dagu using the [quick start](../../README.md). Build the two companion binaries separately.

```sh
go build -o ./bin/dagpublish ./cmd/dagpublish
go build -o ./bin/trafficcheck ./cmd/trafficcheck
```

Only trusted workflow authors should have access to an instance that runs commands with credentials. A read-only Git mount restricts file changes but does not isolate processes from mounted secrets. Keep secrets outside the Git checkout and the published directory. Test the identity provider and both secret backends in a nonproduction deployment before enabling them.
