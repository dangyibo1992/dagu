# Independent releases and selective maintenance

## Current contract

The [manual deployment policy](../../docs/automation/fork-releases.md) is in force.
This proposal describes the next iteration. It does not authorize publishing
packages, activating a cloud service or merging an upstream branch.

## Build once and promote by digest

Start with one private staging release. Give it a fork-specific release ID and
record the exact source revision, target OS and architecture, embedded UI
revision, image digests, checksums, data compatibility and rollback target.
Have CI reject a dirty release checkout and an artifact with no revision.
Preserve license notices and patch attribution. Publish only to a configured
fork-owned repository. Reject an empty destination or an upstream fallback.

Use the same approved digest for staging and deployment. Render Compose,
Kubernetes and Helm configurations in CI and fail if an application image
still points to the original registry path or an unpinned tag. Give installers
an explicit verified local artifact input before using them for this fork.
Review package owner, service restart behavior and desktop signing separately.
The first release should pass a restore drill with real run history before use.

No feed is required. If operators later need release notices, make them opt-in
and scope them to a single fork ID, channel, target and separately pinned
signing key. Verify the manifest before presenting a notice. Reject expired,
wrong-channel or older manifests. A missing feed or failed check leaves the
application alone. Keep installation a deliberate operator action.

## Upstream intake

Use the common ancestor of the actual development branch and a named upstream
snapshot. After the first review, record the last reviewed upstream SHA to avoid
reviewing the same commits twice. Record each selected fix and its prerequisites,
the local behavior it protects, any service or entitlement required and the tests
that prove it on this branch. Preserve existing entitlement checks throughout.

1. Start with Git URL masking, early cancellation of Kubernetes Jobs, retry
   bounds and log pagination. Test the log API and viewer together. Retest
   progress capture, cancellation and exit status on a Job that produces a
   large log. Exercise Vault token and AppRole paths separately.
2. Adapt remote validation permissions, credential masking across child runs,
   and project-aware Git operations in separate changes. Cover a read-only user,
   two projects and a child with its own secret. Test both raw and JSON-escaped
   values in logs and progress snapshots.
3. Treat pending approvals as a separate reliability change. Bind the requested
   decision to the run, step, execution attempt and reviewed workflow snapshot.
   Exercise a stale Feishu callback after retry, a duplicate callback, a missing
   snapshot and a server restart. A stale decision must leave the current
   attempt untouched.
4. Hold namespace migrations, new execution backends and distributed progress
   transport for separate design reviews. Exclude upstream updater wiring,
   cloud-dependent identity and features that require an unavailable entitlement.
   Review a fix for any enabled feature on its merits even when adjacent
   features are excluded.

## Acceptance

- A machine with no cloud activation can start, run a workflow and read
  progress with no release feed. Old settings and caches cannot enable one.
- A release manifest identifies the exact source and previous compatible
  artifact. Every selected deployment target resolves to that artifact.
- A staging upgrade and rollback preserve sign-in, project isolation, Git
  configuration, approvals and old run logs. The release record includes the
  tests, author credits and any data migration requirements.
- An upstream fix can be reviewed, tested, promoted and reverted on its own
  or with explicitly recorded prerequisites. No upstream version comparison
  or automated branch merge participates in this decision.
