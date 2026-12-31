# Feishu and Lark channels

Use **Channels** to save a destination once. Select the channel in a workflow's **Notifications** editor. No application secrets, recipient IDs or webhook URLs belong in workflow YAML. Setup, preview and connection checks send no chat messages. The explicit test delivery sends a harmless sample to the saved destination.

## Before enabling delivery

Use a persistent data directory and the server's encryption keys. Keep the [approval store and Operations key](feishu.md) across restarts. Use the existing notification permissions. With projects enabled, admins maintain shared channels and project users with the required role configure workflow subscriptions within their scope. Use a single approval listener for the configured application. Do not attach another process to the same application event stream.

For the enterprise app, configure one platform at a time. Under **Administration → Operations → Feishu approvals**, enter the app ID and app secret, then enable and save. Dagu reads the tenant key through the enterprise information API on first setup. For Lark or manual tenant entry, open **Advanced settings**. New channels capture this app and tenant automatically. A channel retains its original identity on edit. If you replace the app or tenant, create a separate channel and review its subscriptions. Changing platform, tenant or app ID requires the secret again. For rotation, replace the secret in Operations, check the connection and confirm the new connection status. Channel owners never need the secret.

Enable the enterprise bot, grant permission to send messages as the bot, publish it to the intended audience, and add it to each target group. For approval cards, allow updating the bot's messages, subscribe to `card.action.trigger` using a long connection, and bind each approver's application-specific Open ID to an active Dagu user ID. The user must have current execution rights for the run. No public callback URL is required. See the [approval checklist](feishu.md).

## Create a channel

1. Select **Feishu** or **Lark** in Channels. Name the destination and choose a delivery mode.
2. For **Enterprise app**, choose a group chat ID starting with `oc_` or an individual Open ID starting with `ou_`. For informational messages you can also select **Work email**. This delivers a Feishu message to the account associated with the address. Email grants no approval rights. Use a recipient in the installed tenant. The provider checks bot membership and visibility at delivery.
3. For **Custom bot webhook**, enter the group bot URL and, if signing is enabled, its signing secret. The official HTTPS hosts are `open.feishu.cn` and `open.larksuite.com` respectively, under `/open-apis/bot/v2/hook/`. Allow direct outbound HTTPS to public addresses and synchronize the server clock. Redirects are rejected. Editing with empty secret inputs preserves stored values for the same destination. Replace credentials together when rotating. The server returns configured flags only.
4. Choose text, rich text or a read-only card. An optional plain text summary can use `{workflow}`, `{run}`, `{event}`, `{time}` and `{url}`. The server includes the standard metadata separately. Set Dagu's public URL to the internal address users can open. Run links still require Dagu authorization. Preview uses samples. Save the channel and verify its destination before requesting a test delivery.
5. For actionable cards choose **Approval** on an application channel. The built-in card uses the step prompt and a second confirmation. Custom templates and webhook actions are rejected. Review all prompts before allowlisting. For charges, include the exact account, product, quantity, amount or limit and a clear warning in the prompt. Prompts over 500 characters, required input, human tasks and open chats require review in Dagu. The integration cannot infer missing purchase terms.

## Route events

Select the events on the workflow and enable each subscription for the desired subset. An approval subscription requires only the waiting event and one exact, allowlisted step. Allow only one actionable destination per step. Use separate channels for different recipients. Global and workspace rules are for informational delivery. Examples below do not install any routes.

| Workflow | Event | Channel | Expected delivery |
| --- | --- | --- | --- |
| EIP and ER | Failure | CloudOps group | One operational alert with the run link |
| EIP and ER | Waiting at the named purchase step | Purchase approvals | One interactive application card |
| ER | Success | Individual recipient | Read-only completion message |
| International workflow | Failure | Lark group | Lark delivery when Lark is the configured app, or via a Lark group bot |

An explicit approval subscription takes precedence within the selected project, including when disabled. A waiting rule for the same app recipient is suppressed. Other recipients can receive read-only notifications. Disabling a channel or its subscription stops new routed cards and prevents use of those cards while disabled. Removing a subscription restores the group configured on that project's allowlist entry. Only the default project can inherit the deployment's default group. Leave both group fields empty to use explicit routes exclusively. Removing the [project, workflow and step](feishu.md#project-boundaries-and-reviewed-versions) from the Operations allowlist stops both paths. A rejection affects only that wait. Neither a message retry nor a callback directly creates or pays for an order.

## Validation and recovery

Offline tests used temporary data, synthetic events, fake HTTP and simulated callbacks. Measured request sizes in bytes for the example fixtures were 354, 448 and 437 for signed bot text, rich text and cards, and 308, 428 and 414 for application messages. Actual sizes vary with content. No send occurs on setup. Nonmatching events and disabled channels produced zero deliveries. The approval transport defaults to two workers and 64 queued callbacks per app. The monitor follows a persisted cursor, indexes bindings by run and wait, and retries up to 256 failed run IDs per checkpoint before retaining the current batch. It does not poll workflow history or open a socket per channel.

Check the connection state, app permissions, tenant, bot membership and subscription filters if delivery fails. A successful HTTP response may still contain a provider error. Review ambiguous approvals in the run history before taking any further action. Continue using web approval during outages.

To roll back, disable the channel subscriptions, remove the associated allowlist entries or disable the integration, and confirm the web path works. Remove workflow, workspace and global references before deleting channels. Back up the encrypted stores and the matching keys before reverting server versions. Preserve the decision store. Restore legacy destinations only after explicitly reviewing them. No existing subscription is migrated automatically.

## Workflow-specific cards

For a saved Feishu or Lark channel in **Card** format, add a matching entry to the workflow YAML. Keep the event subscription enabled in Dagu. YAML controls the content and can suppress a success card. It cannot add recipients or enable delivery.

```yaml
notifications:
  - channel: Feishu
    event: waiting
    template:
      title: Purchase approval
      color: orange
      fields:
        - label: Region
          value: Shanghai
        - label: Price
          output: quote.notify_price
      note: Approval authorizes payment.
      button: Review in Dagu
steps:
  - name: Prepare quote
    id: quote
    outputs:
      - name: notify_price
    run: echo 'notify_price=¥120.00' >> "$DAGU_OUTPUT_FILE"
  - name: Review
    depends: [Prepare quote]
    approval:
      prompt: Approve this example?
    run: echo approved
```

Match the saved channel name exactly. Each channel can have one template per event. The supported events are `waiting`, `failed` and `succeeded`. A routed partial success also uses the `succeeded` template. Colors are `orange`, `red` and `blue`. Up to 12 plain-text fields can use a fixed string or a declared `step_id.notify_*` output. Publish only data intended for the chat. Keep credentials out of template text and published values. Missing, masked, multiline and failed-step outputs display as unavailable. Failure cards add the failed step's name. They omit command output and error text.

Cards use the top-level run's saved definition and matching attempt. The optional button opens the run at Dagu's configured public URL. It cannot approve or reject a request. The footer uses Beijing time. Other events, unmatched channels, older definitions and channel tests keep the existing renderer.

### Send only selected success cards

Enable the success subscription for the **Operations** card channel. In this [example workflow](../../examples/feishu-conditional.yaml), change `notify_send=true` to `notify_send=false` to run the same workflow without sending a card.

```yaml
notifications:
  - channel: Operations
    event: succeeded
    when_output: report.notify_send
    template:
      title: Report ready
      color: blue
steps:
  - id: report
    outputs:
      - name: notify_send
    run: echo 'notify_send=true' >> "$DAGU_OUTPUT_FILE"
```

Use `when_output` only with `succeeded`. The referenced step must succeed and publish the exact string `true` in a declared, unmasked `notify_*` output. Other values and missing outputs suppress delivery. Omit the key for unconditional delivery. Empty and null conditions are invalid.

If a retry supersedes the attempt or Dagu cannot verify the saved run definition, Dagu skips that success card to avoid bypassing a possible condition. This also applies to unconditional success cards whose definition is unavailable. Waiting and failure alerts keep their default fallback.
