# Dagu · Self-hosted operations workflows

[简体中文](README.zh-CN.md) · [Operations guides](docs/automation/README.md) · [YAML fields](README_SCHEMA.md) · [Workflow and CLI reference](docs/reference.md) · [Changes](CHANGELOG.md)

**[2.32.0-fork.1](cmd/VERSION) · [Stable fork release](https://github.com/dangyibo1992/dagu/releases/tag/v2.32.0-fork.1)** of [dangyibo1992/dagu](https://github.com/dangyibo1992/dagu). This fork has its own release cycle. Use a reviewed build from this repository. Upstream installers, images and release tags can replace fork features.

Run a maintenance script, wait for a reviewer, then check which files actually ran. Dagu keeps the workflow definition, progress, decisions, logs and outputs together. One binary provides a web UI, CLI, scheduler and execution engine. A single server uses local files and needs no external database or message broker.

| [Review changes before a retry](docs/automation/version-comparison.md) | [Inspect reports from a run](docs/automation/run-results.md) |
| --- | --- |
| ![Changed steps and parameters in two versions](docs/images/version-en.png) | ![Artifact browser with a sample verification report](docs/images/reports-en.png) |

*Local previews with sample data. The interface supports English, Simplified Chinese, Japanese, German and French, with light and dark themes.*

## Run your first workflow

From a fresh checkout of this fork, use Go as specified in [go.mod](go.mod), Node.js 22 and the pnpm version pinned in [ui/package.json](ui/package.json). Build with GNU Make on Linux or macOS, or PowerShell on Windows. The build scripts reinstall UI dependencies. Use a fresh demo directory and leave the final command running.

**Linux and macOS**

```sh
make build
./.local/bin/dagu version
mkdir -p .local/demo/dags
cp examples/quickstart/hello.yaml .local/demo/dags/
./.local/bin/dagu start --dagu-home .local/demo .local/demo/dags/hello.yaml
./.local/bin/dagu start-all --dagu-home .local/demo
```

**Windows**

```powershell
.\scripts\build.ps1
.\.local\bin\dagu.exe version
New-Item -ItemType Directory -Force .local/demo/dags | Out-Null
Copy-Item examples/quickstart/hello.yaml .local/demo/dags/
.\.local\bin\dagu.exe start --dagu-home .local/demo .local/demo/dags/hello.yaml
.\.local\bin\dagu.exe start-all --dagu-home .local/demo
```

Open [localhost:8080](http://localhost:8080), create the first administrator if prompted and open **Executions → hello**. The [example](examples/quickstart/hello.yaml) prints two messages. The `report` step waits for `check` to succeed. Stop the server with Ctrl+C.

For a longer example, try [parallel step progress](docs/automation/step-progress.md). You can run SSH steps against remote hosts from an execution node. Install a Worker only where Dagu should run jobs.

## Use it with a team

| Task | Where to start |
| --- | --- |
| Keep repositories and credentials separate | [Project access](docs/automation/project-safeguards.md), [Git sync and commit provenance](docs/automation/git-repositories.md), [encrypted settings](docs/automation/operations-settings.md) |
| Build a reusable workflow | [Templates and steps](docs/automation/workflow-reuse.md), [workflow examples](docs/reference.md#workflow-examples), [Agent and MCP](docs/automation/agent-assistant.md) |
| Request approval and handle a failure | [Feishu and Lark approvals](docs/automation/feishu.md), [notifications](docs/automation/feishu-channels.md), [safe recovery](docs/automation/safe-recovery.md) |
| Investigate an execution | [Distributed progress](docs/automation/distributed-step-progress.md), [results](docs/automation/run-results.md), [action history](docs/automation/action-history.md), [local audit logs](docs/automation/local-audit.md) |

Only trusted authors should edit workflows that run with credentials. Project permissions restrict application access. Commands can still read files and reach services available to the execution account.

## Upgrade an existing installation

Automatic upstream updates are disabled. Run [upgrade preflight](docs/automation/upgrade-preflight.md) against a consistent copy before switching builds. Pause writers, back up state and reviewed files, then replace the control plane and Workers together. An older coordinator may run files modified after review. Follow the [upgrade and rollback guide](docs/automation/fork-releases.md).

## Development and licensing

[Architecture](ARCHITECTURE.md) · [API schema](api/v1/api.yaml) · [UI development](ui/README.md) · [Agent reference](llms.txt) · [Contributing](CONTRIBUTING.md) · [Upstream credits](docs/upstream-credits.md) · [Patch credits](specs/012-fork-releases/intake.md)

Dagu is licensed under [GPL-3.0-or-later](LICENSE). See [licensing details](LICENSING.md) for the API specification, schemas, examples, embedded API and dependencies.
