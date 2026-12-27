# Git publish (`dagpublish`)

`dagpublish` publishes the workflow YAML files of the `dags/` tree at a
pinned commit of a local Git repository into a dedicated output
directory. It is a single-pod, read-only operation: it opens the
repository in place and never fetches from, pushes to, or writes to any
remote or the repository itself.

## Usage

```sh
dagpublish --repo /srv/git/workflows --sha 1a2b3c4d...full-40-hex --out /srv/published
```

- `--repo`: path of the local Git repository, opened read-only.
- `--sha`: full 40-character commit SHA to publish. Short SHAs and names
  such as branch or tag references are rejected, so the published
  revision is always unambiguous. The commit must already exist in the
  local object store of the repository.
- `--out`: dedicated publish output directory. It must not be shared by
  concurrent publishers.

## Output layout

```text
/srv/published/
├── releases/<sha>/
│   ├── dags/...             workflow YAML from the pinned commit
│   ├── definitions/...      one checksum record per published file
│   └── current.sha          full commit SHA of this release
├── current -> releases/<sha>
└── current.sha -> current/current.sha
```

Consumers point the DAG directory at `/srv/published/current/dags`. The
`current` link is relative, which keeps the output directory
relocatable.

## Run provenance

New releases stage a definition manifest alongside the DAG tree. Each
record is named by the SHA-256 digest of its slash-separated path relative
to `dags/`. It stores the commit, path digest and SHA-256 of the exact
Git blob. A lookup reads only the selected record, release SHA and YAML.
The commit is attributed only when the release path, record, on-disk
definition and execution bytes agree.

Older releases remain usable without a manifest. Republishing the same
SHA reuses those files unchanged. A missing record or edited definition
leaves the published commit unknown. To generate records for an older
commit, publish it into a fresh dedicated output directory.

Only the trusted publisher should have write access to the release tree.
Mount the output read-only for the runtime. The manifest checks consistency
and does not authenticate a publisher.

## Rules

- Only the `dags/` subtree of the pinned commit is published. Files
  elsewhere in the repository are ignored.
- Only regular files with a `.yaml` or `.yml` suffix are published.
  Other tracked files are skipped.
- A symlink or submodule anywhere under `dags/` rejects the whole
  publish: nothing under `dags/` may point outside the pinned tree.
- Every published file must parse as a YAML mapping. One invalid file
  rejects the whole publish before anything is written.
- A commit whose `dags/` tree is missing or holds no publishable YAML is
  rejected as an empty tree.
- The release is written into a staging directory first and then renamed
  into `releases/<sha>`. After staging, the `current` symlink is swapped
  with a single rename, so consumers never observe a missing or
  partially written release.
- Before the swap, a failed publish leaves `current` and `current.sha`
  unchanged and removes staging. If the swap fails, a newly created
  release is removed while a reused release is kept; the previous release
  is retained in either case. The current.sha symlink points to current/current.sha, so the same swap publishes the release and its version.
- Republishing the same SHA reuses the existing release directory.
- Old releases are never deleted automatically, so a rollback is a
  re-run of `dagpublish` with the previous SHA.

## Limits

- The repository is read-only. `dagpublish` has no remote access, uses
  no credentials, and runs no Git hooks. Distribute commits to the
  publishing host with a separate read-only clone or mirror.
- Mount the repository volume read-only and mount a separate output
  volume at `/srv/published` read-write.
- Single pod only. There is no locking or coordination across hosts; run
  one `dagpublish` per output directory at a time.
- The staging rename and the symlink swap require the output directory
  to be on a filesystem that supports atomic renames, such as a local or
  network-mounted POSIX filesystem. Publishing into the repository
  itself is not supported.
- Version tracking is file-backed: `releases/` is keyed by the full SHA
  and `current.sha` records the active release outside the DAG
  directory, so no extra files ever appear in the published tree.
