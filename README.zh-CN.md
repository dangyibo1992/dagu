# Dagu · 自托管运维工作流

[English](README.md) · [团队使用指南](docs/automation/team-guide.zh-CN.md) · [功能文档](docs/automation/README.md) · [版本变更](CHANGELOG.md)

**[2.32.0-fork.1](cmd/VERSION) · [独立分支正式版](https://github.com/dangyibo1992/dagu/releases/tag/v2.32.0-fork.1)**。本仓库由 [dangyibo1992/dagu](https://github.com/dangyibo1992/dagu) 独立维护，使用自己的版本和发布流程。请从本仓库构建或使用团队审核过的发行包，避免上游安装器和默认镜像覆盖分支功能。

把巡检、变更审批、补丁执行和结果核查串成一个 YAML 工作流。团队可以查看执行时用的定义、谁批准了哪一轮操作、各阶段进度和最终报告。一个可执行文件包含 Web 界面、命令行、调度器和执行引擎。单机运行使用本地文件，无需外部数据库或消息队列。

| [重试前核对步骤和参数变化](docs/automation/version-comparison.md) | [查看本次运行的报告和产物](docs/automation/run-results.md) |
| --- | --- |
| ![对比历史执行与当前定义](docs/images/version-zh-CN.png) | ![查看示例工作流的检查报告](docs/images/reports-zh-CN.png) |

*截图来自本地开发环境，使用示例数据。界面提供简体中文、英文、日文、德文和法文，支持浅色与深色主题。*

## 第一次运行

在本分支的新检出目录中操作。按 [go.mod](go.mod) 准备 Go，使用 Node.js 22 和 [ui/package.json](ui/package.json) 指定的 pnpm。构建脚本会重新安装前端依赖。请使用空的演示目录，最后一条命令保持运行。

**Linux 或 macOS，使用 GNU Make**

```sh
make build
./.local/bin/dagu version
mkdir -p .local/demo/dags
cp examples/quickstart/hello.yaml .local/demo/dags/
./.local/bin/dagu start --dagu-home .local/demo .local/demo/dags/hello.yaml
./.local/bin/dagu start-all --dagu-home .local/demo
```

**Windows，使用 PowerShell**

```powershell
.\scripts\build.ps1
.\.local\bin\dagu.exe version
New-Item -ItemType Directory -Force .local/demo/dags | Out-Null
Copy-Item examples/quickstart/hello.yaml .local/demo/dags/
.\.local\bin\dagu.exe start --dagu-home .local/demo .local/demo/dags/hello.yaml
.\.local\bin\dagu.exe start-all --dagu-home .local/demo
```

打开 [localhost:8080](http://localhost:8080)，按提示创建首个管理员，在执行记录中找到 `hello`。[示例工作流](examples/quickstart/hello.yaml) 的 `check` 和 `report` 只输出消息，前一步成功后才执行后一步。按 Ctrl+C 停止服务。

要观察同一步骤中多个阶段如何并行执行，可继续运行[阶段进度示例](docs/automation/step-progress.md)。通过 SSH 管理服务器时，只需执行节点能访问目标主机，无需在每台目标主机上安装 Worker。

## 团队使用

| 想完成的任务 | 相关文档 |
| --- | --- |
| 为不同团队分配项目、仓库与凭据 | [项目权限](docs/automation/project-safeguards.md)、[Git 同步与版本来源](docs/automation/git-repositories.md)、[加密配置](docs/automation/operations-settings.md) |
| 复用现有流程或起草新流程 | [模板与步骤](docs/automation/workflow-reuse.md)、[YAML 示例](docs/reference.md#workflow-examples)、[Agent 与 MCP](docs/automation/agent-assistant.md) |
| 发起审批并处理异常 | [飞书审批](docs/automation/feishu.md)、[通知渠道](docs/automation/feishu-channels.md)、[重试与恢复](docs/automation/safe-recovery.md) |
| 排查任务卡点和操作记录 | [分布式进度](docs/automation/distributed-step-progress.md)、[结果与产物](docs/automation/run-results.md)、[操作历史](docs/automation/action-history.md)、[本地审计日志](docs/automation/local-audit.md) |

拥有工作流编辑权限的人可能通过命令访问执行账号可读的文件和网络服务。涉及凭据的工作流应限可信人员维护，并约束执行账号的权限。

## 从旧版升级

本分支已禁用上游自动更新。先对一致的数据副本执行[升级预检](docs/automation/upgrade-preflight.md)，停写并备份后整体切换控制面和 Worker。旧协调器可能执行审批后改过的文件，避免新旧版本混跑。操作顺序见[团队使用指南](docs/automation/team-guide.zh-CN.md)和[升级与回退手册](docs/automation/fork-releases.md)。

[架构](ARCHITECTURE.md) · [API 定义](api/v1/api.yaml) · [YAML 字段](README_SCHEMA.md) · [命令与配置](docs/reference.md) · [Agent 参考](llms.txt) · [上游贡献者](docs/upstream-credits.md) · [补丁来源](specs/012-fork-releases/intake.md)

Dagu 采用 [GPL-3.0-or-later](LICENSE)。API 定义、示例、嵌入式接口及依赖的许可见[许可说明](LICENSING.md)。
