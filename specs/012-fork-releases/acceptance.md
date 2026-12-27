# Upgrade acceptance for the independent fork

The local baseline is the backend at `6a8b7c8e91f211c6350efe06eeb2ef4fffd1d3d3`.
The candidate is a Windows amd64 working-tree build with embedded UI,
`0.0.0-fork.local.6a8b7c8e9.4-next`. Both use Go 1.27.5 with CGO disabled.
The baseline API and CLI seeded isolated, synthetic data. No production
data or external credentials were required.

| Artifact | SHA256 |
| --- | --- |
| Baseline backend for tests | `F90D98CB2B50896D49934B72AB683DC5BB5E0F36139953F3D89768579E8D52A9` |
| Candidate | `28EEEBB2A5CCF1F2E6D986704BAF04901D64E5D67E5480C42A7FE7EB49552F16` |

This qualifies the tested upgrade with all writers stopped for an isolated
staging rehearsal. It does not qualify a rolling deployment. A release still
needs an identified clean source revision, target-specific artifacts and
validation on the intended deployment platform.

## Verified behavior

| Exercise | Result |
| --- | --- |
| Upgrade a success, failure and human wait, then restore the backup | Existing outputs and IDs survived. Retry reused completed steps. The waiting run resumed. All eight original log digests matched after restoration. |
| Sign in after upgrade and another restart | Both built-in users kept their identity. The original project key retained write, read-only and denied scopes across three projects with the same workflow name. Stale settings writes returned 409. |
| Read Operations and Feishu state from the old backend | The original key decrypted settings without rewriting them. A wrong key returned 503. A valid old card queued one continuation. Duplicates, expired cards, stale iterations and previous attempts could not apply another decision. The message service was simulated. |
| Synchronize against a local bare Git remote | Legacy state, missing paths, conflicts, remote rewinds, interrupted cache writes and corrupt state were exercised. Inspect sync status for conflicts even when pull exits successfully. |
| Validate progress workflows | The candidate accepted the three examples. The baseline rejected all three. Restore older definitions on downgrade. |
| Run the UI with both legacy update flags enabled | The administrator received idle status with no offer. The upgrade operation returned 409. Browser coverage also included review iterations, progress, retry isolation and log pagination. |

## Distributed upgrade matrix

Each scenario ran a file-dependent DAG and a control without dependencies.
The source file was edited after the wait. The control resumed in every
scenario. A blocked run must never execute the changed file.

| Components or state | Observed behavior for the file-dependent run |
| --- | --- |
| All upgraded | The worker used the reviewed snapshot. |
| Old worker with upgraded control plane | The reviewed file survived. This does not qualify old workers for credential masking. |
| Old wait without a snapshot | Completion was stored, admission was refused and the run remained waiting. Start a new review. |
| Legacy item already queued, or snapshot lost before or after enqueue | The upgraded scheduler marked the run failed and disabled retry. |
| Old completion client | The old writer dropped the snapshot reference and dispatch failed safely. |
| Old scheduler | **Incompatible.** The reference was lost and the run stayed queued. |
| Old control plane with new worker, or coordinator-only downgrade | **Unsafe.** The worker executed the edited file. |

The intermediate candidate repeatedly scanned a legacy resume without a
snapshot. Admission now checks for a missing reference before removing the
worker identity. The coordinator sends a specific refusal when verified
files are absent or invalid. The scheduler uses that reason and the current
admission identity to fail only the affected item. Transient storage errors
remain retryable. No new background scan or persistent migration is needed.

## Rollback boundary

An old executable could inspect upgraded history in a copy. Withdrawing
queued retries using that executable deleted records and logs. New code
keeps a legacy retry's history but reports it as aborted if the original
outcome was never stored. Follow the [upgrade and rollback procedure](../../docs/automation/fork-releases.md).

This exercise covered local processes and loopback services. Real Feishu,
external Git authentication, deployed Kubernetes workloads, desktop bundles
and a production cluster remain outside the evidence.
