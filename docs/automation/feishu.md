# Approval cards in Feishu and Lark

The Dagu frontend can send an interactive approval card for an explicitly allowed step of a root workflow. A click submits an ordinary Dagu step decision under the mapped user. The workflow controls all subsequent actions. Only the first valid decision from the web UI or the card takes effect. A rejection applies to one waiting instance. A new run can ask again immediately.

For distributed workflows, the coordinator verifies the [reviewed file
snapshot](project-safeguards.md#distributed-file-review) before a resume.
If a decision was recorded but execution did not resume, check the run
before acting on the card again.

## Prepare one receiver

* Use one frontend pod with built-in authentication, run events, a persistent data directory and [encrypted Operations settings](operations-settings.md). Keep the key file separate from the settings snapshot. Preserve the card database at `<data-dir>/feishu/cards.json` across restarts. It contains bindings, decisions and the event position. Restrict access to the server account.
* In an enterprise self-built application, enable the bot, allow sending messages as the bot and updating its own interactive messages, and add the bot to the intended group. Enable the card action callback `card.action.trigger` over a long connection. Publish the application version and grant access to the intended users. The frontend needs outbound HTTPS and WebSocket access to the selected platform. No public callback endpoint is required.
* Check for other listeners on this application before enabling the receiver. Stop conflicting consumers or use a dedicated application. Two independent consumers can receive different callbacks.
* Collect the app ID, tenant key and each approver's Open ID for that application. For legacy group routing also collect the default chat ID. Match each Open ID to one active Dagu user by immutable ID. Give the user permission to execute the workflow. Neither membership in the group nor a matching email address grants approval rights.

## Configure and verify

1. Sign in as a local administrator. Open **Administration → Security → Settings → Feishu approvals** at `/administration/operations`.
2. Choose the platform and enter the identifiers and the app secret. Leave **Default approval chat ID (optional)** blank to use [explicit channel routes](feishu-channels.md) only. The secret is write-only. Leave the field blank to retain it on edits, and supply a replacement when changing the platform, app or tenant. Use **Validate settings** to check the draft. The credential probe sends no chat message.
3. Add an exact workflow and approval-step name, and add each identity mapping. Keep the allowlist empty until each prompt has been reviewed for display to the whole chat. A group can read its cards even if only one member may decide.
4. Save and enable the integration. Check the connection status. Use a new, harmless waiting workflow for a rollout check after deployment is authorized. Check the prompt, confirmation, destination, run link and Dagu audit actor. Test rejection and a new request before considering workflows with side effects.
5. For a charge, put the account, product, quantity, exact amount or ceiling and a clear charge warning in a short plain-text approval prompt. Never put credentials, arbitrary output or logs there. If any required detail is missing, use the web UI and keep the step off the allowlist.

Only supported approval steps offer buttons. Prompts longer than 500 characters, required inputs, open chats and human tasks need a web decision. Nested workflows are excluded. Cards normally expire after 24 hours. Check the run in Dagu for the authoritative status. Acknowledging a click, recording a decision, queueing a continuation and completing the run are separate events.

## Recovery and rollback

With projects enabled, the receiver watches the default project's run store.
The mapped user must have execution rights there. Grants on other projects
or old workspace labels cannot authorize a click. After a push-back or retry,
review the new card. A previous card cannot approve the new result or display
its terms. Duplicate clicks after a restart use the stored decision.

If a card is missing, check the connection, application publication, bot membership, exact workflow and step names, event storage and the intended recipient. On a refused click check the tenant, original message, identity binding, current Dagu role and whether the step still waits. A disconnected bot leaves web approval available. For an ambiguous result inspect the existing run and audit history before taking any further action. Never replay a purchase or payment from a notification.

Remove a step or user mapping to withdraw its authorization. To rotate credentials, disable the receiver, update the app credentials and mappings, validate, then enable and check status. For rollback disable the integration and use Dagu web approvals. Preserve encrypted settings, their key, and the card database so a subsequent restart can reconcile decisions.

## Offline verification

Run the following commands from the repository root. The frontend integration test uses temporary encrypted settings and a local run repository, a simulated inbox and an in-memory chat. No worker runs the sample workflow.

```sh
go test -p 2 -count=1 ./internal/feishu/...
go test -p 2 -count=1 ./internal/opssettings ./internal/service/frontend ./internal/service/frontend/api/v1 -run 'Feishu|Operations|ApproveDAGRunStep|RejectDAGRunStep'
npm --prefix ui exec --offline -- vitest run --root ui src/pages/settings/operations
```
