# Check a fork upgrade

Use the candidate CLI on the host that holds the history, with the service
account, working directory, environment and mounts used by the installation.
Run once before the maintenance window to find outstanding work. Repeat after
pausing writers, or against a consistent copy with all configured paths pointing
into the copy. The scan takes no lock. A concurrent change can invalidate it.

```sh
dagu upgrade preflight --dagu-home /srv/dagu
dagu upgrade preflight --dagu-home /srv/dagu --config /etc/dagu/config.yaml --format json --strict
```

Without overrides, the CLI uses the normal local configuration search and
environment. A missing optional config file is reported as `defaults_or_env`.
Use `--config` to require a specific file. A remote `--context` is unsupported.
The command never contacts a server or release feed. It does not initialize a
profile, generate keys, repair a queue or refresh snapshot retention.

## Use the report in automation

JSON has the same fields on a blocked scan as on a successful scan. Read
`result`, `config`, `key`, `components`, `runs`, `waiting` and `findings`.
Match findings by `code`. The English `action` is for the operator. A run finding
includes `project`, `dag`, `runId` and `attemptId` when available. Keep reports
private because those identifiers and component IDs describe the deployment.

| Exit | Meaning |
| --- | --- |
| 0 | No blocking findings. Check for `result: review` unless you passed `--strict`. |
| 1 | Invocation or output failure. Discard incomplete output. |
| 2 | `blocked`. Resolve the findings and scan again. |
| 3 | `review` under `--strict`. Confirm unknown versions and which roles are deployed. |

The CLI version is local. Server discovery, its embedded coordinator, worker
heartbeats and service registrations are last recorded observations. Missing,
unversioned and placeholder builds are `unknown`. Standalone schedulers and
coordinators currently register without a version, so strict mode can require
manual review even on an otherwise healthy installation. Verify every running
binary and image digest against your release inventory. A `ready` report means
the local checks passed. It cannot prove fleet completeness, liveness or
compatibility.

## Resolve findings

- For `config_unreadable`, `data_unreadable`, `projects_unreadable`,
  `history_unreadable`, `status_unreadable` or `definition_unreadable`, verify
  the mounted directories, permissions and completeness of the backup. Do not
  start an empty profile in place of missing state.
- For `key_unavailable` or `key_mismatch`, restore the original store key.
  `DAGU_ENCRYPTION_KEY` takes precedence over `data/auth/encryption_key`.
  Desktop fingerprints are checked when available. Elsewhere the scan checks
  readability only. Rehearse decryption separately. For `tls_unreadable`, check
  configured server and peer key and certificate files. The report omits key
  material, file paths, configuration values and raw error messages.
- Drain `running` work. For `queued_retry`, settle the retry or resume with a
  version that understands its saved state. Never withdraw it using a legacy
  CLI. An ordinary first admission is excluded.
- For `missing_snapshot` or `invalid_snapshot`, restore the exact reviewed
  attempt including its retained files, or launch a new run for fresh review.
  For `snapshot_unreadable`, check access before deciding whether to restore.
  Never substitute the current working tree.

The scan reads the latest visible attempt of each run, including nested runs,
ephemeral history, registered projects and their libraries. It recognizes
queued retries from persisted status even when a queue index is absent. It
does not audit orphan queue files. File-dependent distributed waits and queued
resumes need the original snapshot. The scan checks the saved path and archive
digest without extracting the files. Ordinary file-free approvals can continue.

Follow the [deployment and rollback procedure](fork-releases.md) for the
backup, cutover and restoration rehearsal.
