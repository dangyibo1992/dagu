# Native Feishu and Lark notification channels

**Status** Implemented in the local integration worktree with [008 Feishu approvals](../008-feishu/spec.md). See the [operator guide](../../docs/automation/feishu-channels.md) for configuration and rollback. Production rollout is separate.

## Goal

An administrator configures an application once. Channel owners select destinations. Workflow owners route events to saved channels without putting secrets or chat IDs in DAG files. Approvers can act on eligible requests from a card with the same permissions they have in Dagu.

## User journeys

1. In Administration → Operations, an administrator selects Feishu or Lark for an enterprise application, saves its ID, tenant and write-only secret, checks the connection, and manages approver bindings. Reuse the existing application and long connection from 008. Multiple channels can reference that application. The default for existing settings is Feishu.
2. In Channels, an authorized operator selects Feishu or Lark, enters a name and chooses enterprise application or custom bot webhook. Application channels reference a configured application and target either a group by chat ID or a person by Open ID. Webhook channels use the group bound to the URL and can store a signing secret. Reject mismatched providers, tenants and target types.
3. The operator selects a message format, previews a template against sample data and saves. A connection check does not send a message. A separate test delivery requires an explicit action, shows the destination and sends a harmless sample without approval buttons.
4. In the workflow notification editor, a user selects existing channels per event and, for approval, an eligible waiting step. The UI explains why a destination cannot receive approvals. Enforce the same rules on the server.
5. A recipient sees the workflow, run, event, time and authorized run link. An approval card also shows the step and prompt. Payment requests retain the exact account, product, quantity, amount or ceiling and confirmation warning. Templates cannot hide these details or add actions.

## Capabilities

| Delivery mode | Destinations | Formats | Approval |
| --- | --- | --- | --- |
| Enterprise app | Group or person in the configured tenant | Text, rich text, notification card, approval card | Only explicitly enabled and authorized waiting steps |
| Custom bot webhook | Bound group | Text, rich text, notification card | Link to Dagu only |

Support existing notification event filters including waiting, failure, success and cancellation where available. Keep the existing channel types, workflow defaults and notification permissions intact. Use the existing safe template variables. Do not include raw logs, commands, environment values, credentials or arbitrary step output.

## Routing examples

| Workflow | Event | Channel | Behavior |
| --- | --- | --- | --- |
| Huawei EIP and ER | Failure | CloudOps group | One operational alert with a run link |
| Huawei EIP and ER | Purchase approval waiting | Purchase approvals group | One app card with approval and rejection actions |
| Huawei ER | Success | Personal notifications | Read-only completion message |
| An international workflow | Failure | Lark operations group | Deliver through the Lark tenant only |

These examples do not preconfigure destinations or enable delivery. Existing 008 routes continue to work until explicitly replaced. An explicit channel approval route takes priority for that workflow and step. Suppress a duplicate card from the legacy route or an overlapping waiting rule for the same destination. Allow only one actionable destination per waiting instance in this release. Other destinations can receive informational messages.

## Safety and acceptance

- Preserve existing licensing and authorization checks. Restrict channel management, test delivery and use by workspace and role. Selecting a channel cannot expand an application allowlist. Membership in a chat does not grant approval authority.
- Reuse 008 identity binding, tenant checks, current RBAC, expiry, confirmation, audit and atomic claim. Both web and chat must resolve the same waiting instance. A duplicate or late callback must never resume another run. A rejection does not suppress the next run.
- An unavailable channel cannot fail the workflow or block web approval. An ambiguous approval result requires reconciliation. Never retry an approval or execute a purchase from a notification handler.
- Keep secrets and webhook URLs encrypted and redacted across reads, exports, logs and errors. Changes to the application, tenant or destination invalidate stale actions. Deleting an in-use channel requires removing its bindings first.
- Existing installations send no additional messages after upgrade. Disabling a route stops new delivery and invalidates outstanding actions for it. Rollback must retain access to the web approval path.
- Release requires offline tests on both platforms, including application rotation, signed webhooks, API-level errors inside HTTP 200, rate limits, duplicate routing, restart, revocation, wrong tenant, wrong chat and web-versus-card races. No live messages, orders or payments in development.

## Outside this release

No new chat command runner, public callback endpoint, bulk recipient discovery or automatic migration of existing destinations. No changes to purchase thresholds or payment logic.
