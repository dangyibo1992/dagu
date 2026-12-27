# Run results

Open **Artifacts** in the current project and workspace. This page lists root
runs with stored files. **Find run outputs** also works when a run produced
only key/value outputs. Enter a run ID and select **Search** to query the
current workspace. Choose a workflow and run from the first 25 matches to
request its outputs. If the run is missing, try a more specific ID. The
workflow's own **Outputs** panel remains available from its run page.

1. Narrow the server query by workflow name, file pattern, or date. Dates
   refer to run creation, which can be earlier than the start of execution.
2. Filter the loaded runs by part of a run ID. **Reports** filters file names
   by extension, ignoring case. It recognizes HTML, HTM, PDF, Markdown
   (`.md` and `.markdown`), CSV, TSV, XLS, XLSX and ODS. It does not inspect
   file contents or verify that the file is a report.
3. If a match is missing, use **Load more** or change the server query.
   The run ID and report filters apply only to pages already loaded and are
   local to this page. They are excluded from saved views. Each listed run
   has at most 100 files. **Run files** opens the run's own artifact tree.
4. Select a file and check the workflow name, run ID and remote node above
   the preview. Choose **Outputs** to request that run's saved values.
   Search by key or value. Selecting another file returns to **Preview**.
   An output can have an attempt ID. File ownership is available at run
   granularity, so a matching run ID alone does not prove that a particular
   retry wrote a file.

The server checks the run separately for preview, download and outputs.
Listing a file does not grant permission to read it. A missing or inaccessible
run, or a nonempty output response with mismatched workflow or run metadata,
shows **No outputs available**. An authorized run with no recorded values
shows **No outputs collected**. Switching project, workspace or remote node
clears the selected file and the output panel. Keep secrets out of report
files and output values.
