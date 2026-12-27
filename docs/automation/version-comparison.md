# Compare workflow versions

1. Open the workflow file in its project on the intended node. In the Activity
   panel, select a run and open **Definition**. Choose **Compare versions**.
2. Check the project, node and file at the top. Version A starts with the
   selected run's stored YAML. Version B starts with the saved file.
   Choose another run ID on either side to compare two snapshots. **Load older**
   extends the list using the existing history filters. **Swap versions**
   reverses the direction of changes.
3. Review added, modified and removed steps and parameters. For example, if a
   retry changed the command of the `verify` step and introduced a new
   `REGION` parameter, expect `verify` to list the changed command field
   and `REGION` to appear as new. A rename appears as a removal and an
   addition. Unnamed items use their positions. With multiple YAML documents,
   the document number prefixes each entry.
4. Select **YAML** to inspect the structure in split or unified view. This
   view masks configuration values, scripts and parameter defaults. A and B
   distinguish changed values. Comments and formatting can affect the
   source line counts without changing the displayed structure. A change
   to the run's actual input values alone does not change its definition.

The comparison reads the saved file and accessible run snapshots in the
current workflow. No unsaved edits are uploaded. It cannot write, retry,
publish or restore anything. A missing or unreadable snapshot remains
unavailable. Choose another snapshot or verify access. A standalone run
without a workflow file has no comparison picker.

Each source is limited to 256,000 characters. Invalid YAML, deeply nested
documents and excessive alias expansion stop the comparison. For a large
projected diff (2,200 lines or more across both sides, including trailing
blank lines), use the step and parameter summaries.
