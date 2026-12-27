# Updating this fork

The running application has no release feed. Only deploy artifacts built from a
reviewed revision of this repository. A larger version number from the original
Dagu project says nothing about compatibility with this branch.

| Surface | Behavior |
| --- | --- |
| Web UI and development server | Ignore upgrade offers, including cached offers and data from older servers. An administrator can still see a restart notice after the executable on disk changes. |
| Server | Accept legacy `check_updates` and `allow_web_upgrade` settings and their environment variables. Even a value of `true` cannot enable checks or install a release. Existing cache files are ignored. |
| CLI | Use `dagu version` for the local version. [Upgrade preflight](upgrade-preflight.md) inspects a data copy without installing anything. `dagu upgrade` without a subcommand exits with an error, including when a target version, dry run or a forced update is requested. Remove scheduled calls to this command. |
| API and MCP | The administrator status request reports `available: false` and `state: idle`. A start request is refused. An administrator receives HTTP 409 from `POST /system/upgrade`. Access checks still apply. |
| Desktop | No automatic or manual feed check. There is no tray link to an upstream package. Replace the desktop bundle separately if used. |

## Version source

[cmd/VERSION](../../cmd/VERSION) defines the default for Go, Make, PowerShell
and Windows cross-builds. The first independent development line
advances the minor version after the inherited v2.31.1 tag. The fork suffix distinguishes
it from upstream. A numbered suffix such as `-fork.1` identifies a stable build in this fork.
The extra `-next` denotes an unpublished build. Generic SemVer tools can
classify any hyphenated version as a prerelease. Use the exact tag and digest.
Check [the change log](../../CHANGELOG.md) for compatibility notes.

For a new version, update that file, both README headers and
the change log together. Run `go test ./cmd ./scripts/fork-release` and
verify `dagu version`. An explicit `make build BUILD_VERSION=...` or a
Go linker stamp overrides the default. The release tool requires an explicit
stamp in the executable metadata. A version string alone cannot identify
the exact code or prove that the UI was built from the same checkout.

## Deploy a reviewed build

Use the [fork release tool](fork-release-tool.md) to verify the offline package, rollback target and rendered images before deployment.

1. Record the source commit and build a clean checkout with the repository's
   UI and Go build procedure (`make build` in a POSIX shell).
   Worker setup cannot infer a trusted image from a version.
   Supply a reviewed image by digest. Inspect `dagu version`. Keep a checksum and a copy of the previous binary
   or image digest for rollback.
2. Check the deployment configuration. The inherited download installers in
   `scripts/installer.sh` and `scripts/installer.ps1` fetch upstream packages.
   Do not run them to update a fork installation. The stock Compose, Helm and
   Kubernetes examples also reference upstream images. Override every image,
   including workers, with a reviewed fork image pinned by digest. Check for
   external package-manager or container automation that could undo this choice.
3. Rehearse on a separate data copy. Test sign-in, project isolation, Git
   synchronization and a sample run that uses step progress. Check that the
   application makes no release checks with legacy settings turned on.
4. Freeze new submissions, scheduled admissions, approvals and retries,
   including CLI, API and Feishu decisions. Drain active workers. Identify
   any file-dependent distributed run already waiting for review. A legacy
   wait without a verified bundle needs a new run and a fresh review.
5. Stop writers and take one consistent backup of configuration, workflow
   definitions, the data directory, run logs and attempt directories including
   `.waiting-files`. Preserve the encryption key separately. Keep the previous
   artifact with its digest. Rehearse restoration before switching versions.
6. Replace every coordinator, scheduler, frontend, decision client and worker
   while dispatch is paused. Bring up the new coordinators first. Keep old
   writers out of the shared data directory. A legacy coordinator can execute
   files edited after review even with a new worker. An old scheduler or CLI
   can discard snapshot metadata.
7. Restart with the same account and paths. Verify the installed digest,
   sign-in, projects, Git status, old logs and a disposable approval with a
   changed source file. Resume traffic only after all writers agree.

## Rollback

Stop admissions and pause dispatch and approvals again. Use the **new**
version to settle or withdraw queued retries. The baseline CLI can delete
both history and logs when withdrawing a queued retry. Save a separate copy
of the current state for reconciliation, including any external side effects
since the backup. Never downgrade a single coordinator on a shared queue.

Restore the previous application set and its matching pre-upgrade snapshot
together. Reconcile later decisions and completed work before re-enabling
execution to avoid repeats. Restore compatible workflow definitions too.
The `6a8b7c8e9` baseline rejects the `progress` field. Disable update checks
again if that build supports them. Verify the same identities, history,
waiting steps and original step logs after recovery.

This policy starts when the new build is deployed. It cannot change an older
process, a separately installed desktop app, or a package manager.

See the [acceptance matrix](../../specs/012-fork-releases/acceptance.md),
[selected fixes](../../specs/012-fork-releases/intake.md) and
[release design](../../specs/012-fork-releases/spec.md) for source revisions
and the proposed artifact and upstream review process.
