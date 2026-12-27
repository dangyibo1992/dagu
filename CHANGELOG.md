# Dagu fork change log

[English README](README.md) · [中文说明](README.zh-CN.md) · [团队使用与升级指南](docs/automation/team-guide.zh-CN.md)

## Unreleased

- The scheduler now detects missed file-change events for global and workspace base configuration on the existing poll. Adapted from [#5376](https://github.com/dagucloud/dagu/pull/5376) by Afnan B.R. and Yota Hamada.
- The workflow list shows [missed schedule slots](specs/086-backfill.md) for workflows that use their slot. Open the count to review the period before backfilling or dismissing it. Each batch shares one DAG lookup scope. Adapted from [#5313](https://github.com/dagucloud/dagu/pull/5313) by Daksh Pathak and [#5361](https://github.com/dagucloud/dagu/pull/5361) by Bernardo Araújo Iannini, both with Yota Hamada.
- Removed Incident Management pages, API endpoints and background delivery to PagerDuty and SolarWinds. Existing records remain available to storage migration. If you previously enabled incident routing, arrange replacement delivery and handle outstanding incidents before upgrading. Ordinary notification channels and routes remain available.

## [2.32.0-fork.1](https://github.com/dangyibo1992/dagu/releases/tag/v2.32.0-fork.1) · 2026-12-27

This is the first independent minor version after the inherited `v2.31.1` tag. The summary covers the fork's changes since that baseline, including work already on this branch. It makes no compatibility claim for similarly numbered upstream builds. The [source version](cmd/VERSION) identifies the release. Record the commit and binary digest for each tested build.

### Workflows and operations

- Compare a saved workflow with an execution snapshot or compare two runs. The [comparison](docs/automation/version-comparison.md) highlights changed steps, parameters and YAML structure. [Execution provenance](docs/automation/git-repositories.md) includes a Git commit only when the captured definition can be verified.
- Start with [shared templates](docs/automation/workflow-reuse.md) or copy selected steps. Review the disabled copy and its credential references before enabling it.
- Report [parallel phases](docs/automation/step-progress.md) inside one step while keeping sequential V1 events. [Distributed Workers](docs/automation/distributed-step-progress.md) can replay unacknowledged updates after a reconnect. Retry still operates on steps.
- Inspect [results and reports](docs/automation/run-results.md), filter [operation history](docs/automation/action-history.md) by project and prepare a redacted [Agent request](docs/automation/agent-assistant.md) locally.
- Updated workflow editing, execution logs, approvals, schedules, queues, monitoring, administration and search. The UI supports five languages, dark and light themes and narrow screens. Optional panels [load on demand](docs/automation/frontend-loading.md).

### Access and recovery

- Configure project repositories and [encrypted operations settings](docs/automation/operations-settings.md). Git sync preserves conflicts on remote changes. Credential masking covers additional error and retry paths.
- [Feishu and Lark](docs/automation/feishu.md) route approvals by project and check the current review round. A stale action cannot decide a later review. [Recovery](docs/automation/safe-recovery.md) checks retained files for distributed execution.
- [Manual deployment](docs/automation/fork-releases.md) replaces upstream release checks. The CLI provides [read-only preflight](docs/automation/upgrade-preflight.md) and the [offline release tool](docs/automation/fork-release-tool.md) checks provenance, UI content and rollback artifacts.

### Before upgrading

1. Pause new runs and approvals. Drain work and back up definitions, configuration, run data, logs and waiting files. Keep encryption keys separately.
2. Replace coordinators, schedulers, clients and Workers together. An old coordinator can run changed files after approval. Re-submit legacy waits that lack verified review files.
3. Before rollback, settle queued retries using the new CLI. The old CLI can delete their history. Restore the matching data and YAML with the old binaries. The tested `6a8b7c8e9` baseline rejects `progress`.

The release includes Windows and Linux x86-64 archives with the web UI. Verify the archive checksum and test your cluster, repository permissions and messaging delivery before deployment. See [selected upstream fixes and contributor credits](specs/012-fork-releases/intake.md) and [original project credits](docs/upstream-credits.md).
