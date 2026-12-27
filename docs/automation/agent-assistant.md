# Prepare a request for your AI agent

Open **Integrations → AI agent assistant**, or open a workflow, press
**Ctrl+K** (**⌘K** on macOS), and select **AI agent assistant**. The
assistant prepares text locally. Opening it does not create a key, send
content to an AI service, or change a workflow.

- **Draft YAML** builds a two-to-eight-step Dagu graph with sequential
  dependencies or independent parallel steps. **Copy YAML** copies just
  this example. **Copy request** includes instructions for an agent to
  adapt the draft. Review the proposed YAML in the editor before saving.
- **Explain a failure** asks an agent to distinguish failed steps from
  downstream cancellations and suggest checks. **Check a run** asks for
  progress, blockers and missing information.
- From a selected run, both requests include a frozen summary of the
  run status, step counts by status and up to eight one-based positions
  of failed, rejected or partially successful steps. Reopen the assistant
  for an updated snapshot. Names, IDs, YAML, parameters, logs, error
  strings, outputs and credentials are excluded from this summary.

Review **Agent request** before copying it to a trusted client. If no MCP
connection is available, give the agent only the redacted context needed
for the question. Counts alone cannot establish a root cause.

For a local server, the request can suggest a single `dagu_read` call
with `target=diagnose` or `target=run`. It uses placeholders. Confirm the
server, project when enabled, workflow name and run ID before authorizing
the read. A remote node gets no local MCP request template.

Use a viewer key restricted to the intended resources. An administrator
can configure a client through **Integrations → AI agents** under built-in
authentication on the local server. A prompt cannot restrict a client's
permissions. Review its tool permissions and any data it can read before
connecting it. See [Project access and recovery](project-safeguards.md).
