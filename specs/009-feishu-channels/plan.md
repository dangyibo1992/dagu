# Delivery plan

## Entry conditions

Keep this backlog separate while 008 is active. After 008/T006 passes and its reviewed changes are integrated, bring this planning commit into the project baseline and synchronize the DevPilot worktree before queueing these tasks. Confirm the existing application settings, approval service and notification API against the integrated revision. Follow repository rules for API generation. Coordinate any generated client updates with the API owner before enabling UI work.

## T001 · Provider contracts and storage

Extend the notification channel and target model, API validation, public projections and encrypted storage. Distinguish platform, transport, recipient type, destination, application reference and message format. Application credentials stay in Operations. Treat webhook URLs and signing secrets as write-only, retain unchanged secrets on edit and remove obsolete fields when switching modes. Test round trips, invalid combinations, workspace isolation, access checks, redaction and old records. Review the shared provider interface before starting parallel work.

## T002 · Custom bot delivery

Implement a dedicated sender with approved Feishu and Lark webhook URL validation, outbound network safeguards, signature generation and provider response parsing. Render valid text, rich text and read-only cards. Use deterministic fake clocks and fake HTTP to cover signing, redirects, bad destinations, throttling, application errors, duplicate handling and redacted diagnostics. Keep generic Webhook behavior intact.

## T003 · Application delivery

Use the 008 client and encrypted application reference. Verify the selected domain is applied to API and long-connection clients. Resolve group and personal recipients visible to the app. Expose connection state, preview and explicit test delivery paths. Reuse one connection per application. Use fake clients to test rotation, disabled applications, mismatched app IDs and changes to a destination. Keep sender code separate from T002 until integration.

## T004 · Approval routing

Integrate T002 and T003 with notification dispatch and 008. Only enabled app routes for allowlisted waiting steps can create actionable cards. Resolve route precedence before sending. Deduplicate by platform, application, workflow, run, attempt, step, waiting instance and destination. Use the existing persistent decision record. Update cards when a web or chat decision wins. Test late responses, concurrent decisions, restart, disabled accounts, unavailable delivery and rejection followed by a new run.

## T005 · Operator interface

Expose both providers in Channels and the workflow notification editor. Add platform selection in Operations, mode-specific fields, safe previews, connection status, explicit test delivery, accessible validation and disabled-state explanations. Use existing translations and role checks. Cover channel creation, editing without leaking credentials, selecting different destinations per event, webhook approval rejection and compatibility with existing providers.

## T006 · Acceptance and handoff

Drive fake outbound transports and simulated callbacks through real local notification routes for both platforms. Verify the PRD examples, error behavior, permissions, card safety, duplicate prevention and zero extra sends on upgrade. Document prerequisites, app permissions, credential rotation, recipient IDs, examples, disabling routes, migration from 008 and rollback. Keep production settings untouched. Release requires review of all offline gates and a separate rollout decision.

## Performance

Use existing notification events and connection lifecycle hooks. Do not scan DAG history, add polling or establish a socket per channel. Match indexed rules per event, bound retries and queues, and stop workers when disabled. Use existing deduplication and retention. No historical replay on upgrade. T006 records measured payload sizes and verifies idle behavior and bounded fan-out.
