# Prepare an offline fork release

Run this from the root of a clean, reviewed checkout of `dangyibo1992/dagu`.
The [release policy](fork-releases.md) applies. The tool only reads local
artifacts and writes a new staging directory. It never installs, publishes,
pulls an image or executes the candidate. Use the repository Go toolchain.
The first build of the tool needs its Go modules in the cache for offline use.

## Prerequisites

- Use a full checkout with the rollback commit in its history. Start with an
  empty build directory outside the repository. The candidate and rollback
  executable must be different reviewed fork builds for the same OS and
  architecture. Both need Go VCS metadata with a clean Git revision.
- Start with [cmd/VERSION](../../cmd/VERSION). Assign a unique fork ID for each staged candidate, such as `2.32.0-fork.1.stage.2-next`.
  Reserve a numbered suffix such as `-fork.1` for a release and use `-next` for an unpublished candidate. Do not use `-buildvcs=false` or omit the
  linker version. The tool inspects the build metadata directly.
- Retain the previously approved executable and its trusted checksum outside
  the candidate directory. Verify that checksum before preparation. A dirty
  candidate or a checkout without a qualifying rollback build can exercise
  development tests but cannot produce this release package.
- Review `specs/012-fork-releases/intake.md` for attribution. Prepare a small
  redacted Markdown evidence file recording tests, restore results, target,
  migration requirements and limitations. Never include secrets or live data.

## Build and prepare

These examples use a POSIX shell. Set `STAGE` to the absolute staging directory
and `PREVIOUS` to the verified previous executable. Set `RELEASE_ID` to the
approved candidate ID before running the commands. Use a fresh checkout to
avoid stale ignored UI chunks. During an offline rehearsal, stage pnpm and Go
dependencies in advance and set `GOPROXY=off`.

```sh
set -eu
: "${STAGE:?}" "${PREVIOUS:?}" "${RELEASE_ID:?}"
go test ./scripts/fork-release
go build -o "$STAGE/fork-release" ./scripts/fork-release
(cd ui && pnpm install --frozen-lockfile && pnpm build)
make cp-assets
go build -buildvcs=true -ldflags="-X main.version=$RELEASE_ID" -o "$STAGE/candidate" ./cmd
"$STAGE/fork-release" prepare -binary "$STAGE/candidate" -rollback "$PREVIOUS" \
  -evidence "$STAGE/evidence.md" -out "$STAGE/package" \
  -compatibility 'Stop all writers. Restore matching state and workflow definitions before downgrade.'
```

Preparation checks Git status before and after inspection. It compares the
candidate revision with HEAD, records the Git tree of `ui/` and verifies that
the current `bundle.js` bytes occur in the executable. The full binary checksum
covers all embedded assets. The entry check cannot prove the origin of ignored
build outputs. Use a controlled build worker and an independent release review.

A new package contains the target executable, license notices, patch credits,
evidence and `manifest.json`. The manifest records both target binaries and
their checksums, the UI revision and entry checksum, the data compatibility
note, ancillary file hashes and an optional image digest. Keep the rollback
executable separately. Existing directories are refused. A partial directory
without a completed manifest cannot verify.

## Verify and rehearse rollback

Protect the manifest SHA256 printed during preparation in a separate trusted
approval record. A checksum stored alongside the bundle alone cannot establish
authenticity. On an isolated target, use a trusted copy of the verification
tool and the approved digest. This step needs neither Git nor the checkout.

```sh
"$STAGE/fork-release" verify -package "$STAGE/package" \
  -manifest-sha256 "${APPROVED_SHA256:?}" -rollback "$PREVIOUS"
```

Verify immediately before staging and again before promotion. If verification
fails, keep the running version unchanged. Use only the exact verified bytes.
Drain writers and rehearse on a separate data copy with matching keys. Check
login, project grants, approvals, the Git baseline and old logs. Stop the
candidate before restoring the previous executable together with the matching
state and older YAML definitions. Repeat those checks. Never downgrade only
the coordinator. Follow the [compatibility matrix](../../specs/012-fork-releases/acceptance.md)
for distributed runs.

## Image targets

For an image release, pass the same explicit `-image "$IMAGE"` to both
`prepare` and `verify`. The sole supported repository is
`ghcr.io/dangyibo1992/dagu`. Supply the exact approved address with
`@sha256:` and 64 lowercase hexadecimal digits. Record evidence linking that
image to the reviewed source and build. The tool compares references locally. Registry contents and provenance need
a separate review.

```sh
"$STAGE/fork-release" check-images -image "${IMAGE:?}" \
  "$STAGE/compose.yaml" "$STAGE/kubernetes.yaml" "$STAGE/helm.yaml"
```

Give this command the final rendered application workloads only. Every input
file needs at least one service or container. All images must match the single
pin, including workers and init containers. Local Compose builds, unpinned
tags, upstream references and mixed digests fail. Check unrelated monitoring
and test workloads under their own image policies.

[The read-only workflow](../../.github/workflows/fork-release-checks.yaml)
renders the minimal Compose example, both Kubernetes deployments and both
Helm modes with a temporary fixture digest. The chart uses a tag for labels,
so the workflow substitutes the digest in the rendered image fields. These
fixtures are for validation only. Manual dispatch also runs a local packaging
drill with two distinct versions built at the same revision and a tamper test.
It does not publish artifacts or qualify a real rollback target.
