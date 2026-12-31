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
* Collect the app ID and app secret. For approval actions, let the app [read the operator’s contact record](https://open.feishu.cn/api-explorer?from=op_doc_tab&apiName=get&project=contact&resource=user&version=v3) and email. Include all approvers in its directory visibility. Informational notifications do not use this lookup.

## Configure and verify

1. Sign in as a local administrator and open **Administration → Operations → Feishu approvals** at `/administration/operations`. Enter the app ID and app secret. **Test connection** checks credentials without sending a message. Enable the integration, save and check its status.
2. Open **Advanced settings** for Lark or a fallback group. Leave the secret blank to retain it unless changing the platform or app ID.
3. Sign in with an SSO account whose provider returns `email` and `email_verified: true`. The account is identified by issuer and subject. On each click, Dagu looks up the operator’s Open ID in the app directory and uses the first available field in order of preference, `enterprise_email` then `email`. The entire address must match exactly one verified SSO mailbox, ignoring case. A username alone cannot authorize a click. Keep these addresses under organizational control. The account needs permission to execute the workflow. A failed lookup leaves the approval waiting.

   After upgrading, changing email, or saving Operations OIDC or role settings, sign in again to refresh approval access. A verified mailbox is valid for at most the configured session lifetime. Changes made only at the identity provider take effect at the next login or when that evidence expires. Disable the Dagu account for immediate revocation. If the provider cannot verify email, approve in the web UI.

   When the YAML filename and the workflow name differ, grant approval access to the workflow name. Review any previous entries saved under a filename. Notification subscriptions stay with the original file.
4. Create an enterprise [approval channel](feishu-channels.md) for the intended group or person. Open the workflow’s **Notifications → Feishu approval permissions**, select the permitted steps and save. Separately subscribe the channel to the waiting event for each selected step. The permission dialog saves independently of the subscription draft. An empty list authorizes no steps. Verify with a harmless waiting workflow, checking the destination, run link, confirmation and audit actor.
5. For a charge, put the account, product, quantity, exact amount or ceiling and a clear charge warning in a short plain-text approval prompt. Never put credentials, arbitrary output or logs there. If any required detail is missing, use the web UI and keep the step off the allowlist.

Only supported approval steps offer buttons. Prompts longer than 500 characters, required inputs, open chats and human tasks need a web decision. Nested workflows are excluded. Cards normally expire after 24 hours. Check the run in Dagu for the authoritative status. Acknowledging a click, recording a decision, queueing a continuation and completing the run are separate events.

## Project boundaries and reviewed versions

One receiver follows each allowlisted project's own event stream and keeps
separate positions in the card database. On first enablement it starts at
the current end of the stream. Use the web UI for earlier waits. Existing
allowlist rows without a project continue to cover only the default project.
An administrator can choose an active project in Operations. The saved
entry includes both its name and immutable ID. A deleted project stays
inactive even if someone creates another with the same name. Remove the
obsolete entry and review the replacement project's destination separately.

The following example illustrates entries in the encrypted allowlist.
The project ID comes from the server's project picker.

```json
[
  {"dag":"release","step":"deploy"},
  {"project":"alpha","projectId":"example-alpha-id","dag":"release","step":"deploy","chatId":"oc_alpha"},
  {"project":"beta","projectId":"example-beta-id","dag":"release","step":"deploy"}
]
```

Here the default project can use the default group. Alpha has a separate
fallback group. Beta needs an explicit [approval subscription](feishu-channels.md)
in its project. A disabled or broken subscription suppresses fallback.
Use a different group for each audience. Dagu checks approvers' permissions
but cannot restrict who reads a group message.

Check the project, run, attempt, review iteration, runtime profile, workflow
hash, Git commit and reviewed file digest before confirming. The prompt is
the workflow author's change summary. Dagu marks unavailable metadata and
never infers a commit from the current checkout. Review missing details in
Dagu. A distributed wait with unverifiable files gets a read-only card.
Restore the retained snapshot or start a new run to review different files.
The web UI can still reject the original wait.

## Recovery and rollback

The mapped user must have current execution rights in the original project.
The server rechecks the mapping, destination, project, role and waiting
instance before writing the decision. Grants on other projects or old
workspace labels cannot authorize a click. After a push-back, retry or
snapshot change, review the new card. Duplicate clicks after a restart use
the stored decision. A recorded approval may still be waiting for other
steps or blocked during resume. Check for queued, running or terminal status
on the original run before taking further action.

If a card is missing, check the connection, application publication, bot membership, exact workflow and step names, event storage and the intended recipient. On a refused click check the original message, directory email, verified SSO mailbox, current Dagu role and whether the step still waits. A disconnected bot leaves web approval available. For an ambiguous result inspect the existing run and audit history before taking any further action. Never replay a purchase or payment from a notification.

Remove a step, disable the account or revoke execution rights to withdraw authorization. To rotate credentials, disable the receiver, update the app credentials, validate, then enable and check status. For rollback disable the integration and use Dagu web approvals. Preserve encrypted settings, their key, and the card database so a subsequent restart can reconcile decisions.

## Offline verification

Run the following commands from the repository root. The frontend integration test uses temporary encrypted settings and a local run repository, a simulated inbox and an in-memory chat. No worker runs the sample workflow.

```sh
go test -p 2 -count=1 ./internal/feishu/...
go test -p 2 -count=1 ./internal/opssettings ./internal/service/frontend ./internal/service/frontend/api/v1 -run 'Feishu|Operations|ApproveDAGRunStep|RejectDAGRunStep'
npm --prefix ui exec --offline -- vitest run --root ui src/pages/settings/operations
```
