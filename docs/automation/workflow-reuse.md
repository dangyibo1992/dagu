# Team workflow templates and reusable steps

A template is a saved workflow with the label `template` or `template=true`.
It uses the same repository, review process and read permissions as other
workflows. Adding the label does not grant access or stop an existing schedule.
Keep dedicated templates disabled and store credentials as secret references.
The name, step names and any YAML copied to the clipboard may be visible to
someone using the browser.

## Publish a team template

1. In the target workspace, open **Workflows → New**. Save a workflow named
   `team-check`. For a named workspace, keep its existing workspace label.
2. Save the following example. Omit `workspace=ops` in the default workspace.

```yaml
labels: [template, workspace=ops, team=infra]
disabled: true
steps:
  - name: preflight
    run: echo ready
  - name: verify
    run: echo checked
```

3. Team members with workflow write access can choose it under **Workflows →
   New → Use a workflow template**. With projects enabled, a server admin can
   also add the label to an existing local **Library** workflow to make the
   template available across projects. Review the library workflow's existing
   callers before changing its settings. Disabling a shared workflow also
   prevents new runs by callers.

The picker searches the target workspace in the current project. When **All**
is selected, new workflows target the default workspace, so select a named
workspace first to use its templates. The Library option appears only on the
local node with projects enabled. Remote nodes use their own workspace list.

## Create a workflow or take just one step

- Enter an unused name, open the picker and select the source. Check the
  destination and step names. **Create** reads the source again. A changed or
  inaccessible source requires a fresh selection. The server validates a new
  file and rejects a duplicate name. No existing workflow is overwritten.
- The copy sets `disabled: true`, drops the source name and template marker,
  takes the destination workspace and omits the source schedule, file watch,
  webhook and restart policy. Check the YAML, inherited base settings,
  parameters, credentials, worker selectors, paths, notifications and any
  calls to other workflows. Remove `disabled: true` only after review.
- To take one step, click the copy icon next to its name, cancel creation and
  paste under `steps` in the destination YAML editor. Match list or mapping
  syntax and indentation. Resolve name collisions and check dependencies,
  parameter references, secrets and custom step types before saving. A copy
  includes only the selected step. Copying does not save or run anything.

Use one valid YAML document with a non-empty list or mapping of steps. YAML
aliases and merge keys are rejected because extracted steps may depend on
anchors outside the selection. Copies are independent of future changes to
the source. For a shared operation that should follow later edits, use an
existing sub-workflow call instead.
