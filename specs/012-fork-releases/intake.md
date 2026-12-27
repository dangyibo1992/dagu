# Selective upstream intake

The first review covers [e9611b937 through 59c86e4aa](https://github.com/dagucloud/dagu/compare/e9611b937...59c86e4aa)
against the fork's [operations branch at 6a8b7c8e9](https://github.com/dangyibo1992/dagu/commit/6a8b7c8e91f211c6350efe06eeb2ef4fffd1d3d3).
The common ancestor predates the fork's default branch at 49f9bef6e by 150
commits. The review covers 496 commits. Use the upstream endpoint of this
review as the starting point for the next one.

## First batch

These eight changes include the original regression tests. The selection
keeps the existing project, approval and entitlement models intact. It
requires no new module dependencies, cloud activation or data migration.

| Origin | Behavior to preserve | Contributors |
| --- | --- | --- |
| [ee0a95cc8](https://github.com/dagucloud/dagu/commit/ee0a95cc8a2bb204a8e9efcee4af5d05fa8be9f1) | Hide tokens echoed in Git errors even when the URL contains an empty password. | Steven, Yota Hamada |
| [a693f863e](https://github.com/dagucloud/dagu/commit/a693f863e1aabf8b0bdb462605d6282c59bff23b) | Omit credentials from the repository printed by `sync status`. | Yota Hamada |
| [c3d3568b3](https://github.com/dagucloud/dagu/commit/c3d3568b3d4e6934b9f64170be82199a7e3187f2) | A kill before execution prevents Job creation. Trim trailing hyphens after truncation. | Steven, Yota Hamada |
| [9d5c9a248](https://github.com/dagucloud/dagu/commit/9d5c9a24878f8c379658cd70fbc83332d64bf21c) | Cap linear and exponential backoff and avoid overflow when applying jitter. | Steven, Yota Hamada |
| [f7d720e2e](https://github.com/dagucloud/dagu/commit/f7d720e2efffef82d61a54d36e246d46af2f7c98) | Honor cancellation in Vault token calls and reject deleted KV v2 versions. Preserve the fork's AppRole path. | Steven, Yota Hamada |
| [88e02b183](https://github.com/dagucloud/dagu/commit/88e02b1830496dde01c2c055aaaa70143f582684) | Check for another line after a full page and return an exact count at EOF. | Md. Amdadul Bari Imad |
| [aa335d9dc](https://github.com/dagucloud/dagu/commit/aa335d9dc41c72614f02834b812ccd8e5db637a5) | Keep the next page available in the step and execution log viewers. | Jiaxi Zhao, Yota Hamada |
| [a394212bc](https://github.com/dagucloud/dagu/commit/a394212bc04afe93202e34be6f1f049fe5b83ece) | Render both Mermaid views in strict mode. | Yota Hamada |

Keep the two log changes together for rollout or rollback. The browser
regression uses a long-line prefix and a short-line suffix to force a low
estimate. From a completed step's Progress tab, open the log, jump to line
one and page forward twice. The last page must contain 502 of 2,502 lines
with no further page available.

## Second batch

The following changes adapt fixes to local project grants, the fork's Git
service and its existing Feishu decision guard. Only the listed behavior
is included. The fork keeps its project model and entitlement checks.

| Area | Upstream references | Behavior verified on this fork |
| --- | --- | --- |
| Remote access | [#5557](https://github.com/dagucloud/dagu/pull/5557) | Remote validation needs workflow write access. Local project grants alone cannot authorize remote reads or streams. |
| MCP | [#5730](https://github.com/dagucloud/dagu/pull/5730) | Each request must match the session's caller, credentials, roles and grants. A fresh session sees the current project rights. |
| Git operations | [#5729](https://github.com/dagucloud/dagu/pull/5729), [#5482](https://github.com/dagucloud/dagu/pull/5482) | Publish from the last completed pull or write, check the remote branch on push and refuse CLI requests for another project. |
| Git state | [#5477](https://github.com/dagucloud/dagu/pull/5477), [#5488](https://github.com/dagucloud/dagu/pull/5488), [#5481](https://github.com/dagucloud/dagu/pull/5481), [#5484](https://github.com/dagucloud/dagu/pull/5484) | Report unreadable state and unsaved failures. Recover interrupted writes only inside the private clone. |
| Credential handling | [#5581](https://github.com/dagucloud/dagu/pull/5581), [#5577](https://github.com/dagucloud/dagu/pull/5577), [#5620](https://github.com/dagucloud/dagu/pull/5620), [#5625](https://github.com/dagucloud/dagu/pull/5625), [#5636](https://github.com/dagucloud/dagu/pull/5636) | Preserve literal values and child precedence. Mask child arguments in parent status, escaped strings in logs and progress. Only the reference helper from [#5564](https://github.com/dagucloud/dagu/pull/5564) was needed. |
| Reviews | [#5760](https://github.com/dagucloud/dagu/pull/5760) | Web and API decisions check the reviewed iteration during the write. Feishu also checks default-project rights, card identity and previous decisions after a restart. |

See the [operator notes](../../docs/automation/project-safeguards.md) for
compatibility and recovery. These changes address another 14 of the 35
priority candidates.

## Third batch

| Area | Upstream references | Fork behavior |
| --- | --- | --- |
| Distributed review | [2af48dd5d](https://github.com/dagucloud/dagu/commit/2af48dd5d) | Retain verified file dependencies with the project attempt. Refuse a resume if its reviewed files cannot be recovered. |
| Coordinator | [40b21a3d0](https://github.com/dagucloud/dagu/commit/40b21a3d0), [900629a2c](https://github.com/dagucloud/dagu/commit/900629a2c) | Validate status payloads and contain RPC panics without exposing the panic value. |
| Retry and evaluation | [f18f3238b](https://github.com/dagucloud/dagu/commit/f18f3238b), [8e12a1698](https://github.com/dagucloud/dagu/commit/8e12a1698), [9f0505c75](https://github.com/dagucloud/dagu/commit/9f0505c75) | Reject interval overflow, bound environment reference expansion and restore the prior outcome when a queued retry is withdrawn. |
| Worker lifecycle | [8a8e55f03](https://github.com/dagucloud/dagu/commit/8a8e55f03), [24ecc3ce6](https://github.com/dagucloud/dagu/commit/24ecc3ce6) | Honor stop during startup and isolate logs by project, workflow, run and attempt. |
| Results | [c50b4d80c](https://github.com/dagucloud/dagu/commit/c50b4d80c), [b30f89a2b](https://github.com/dagucloud/dagu/commit/b30f89a2b), [6012f16d3](https://github.com/dagucloud/dagu/commit/6012f16d3), [dcf11f284](https://github.com/dagucloud/dagu/commit/dcf11f284) | Preserve edits during close, report pre-start failures, read live outputs only for the same attempt and surface final archive write errors. |
| Tunnel | [6b2c7e3e0](https://github.com/dagucloud/dagu/commit/6b2c7e3e0) | Enforce tunnel-specific network, sign-in and terminal settings. |

The fork also masks child retry arguments and parallel items in history.
Replacement values come from the parent call. The change extends the second
batch and does not count as another upstream commit. All 35 priority items
are covered. Another 130 changes depend on usage, 96 need separate design
and 235 fall outside this review's implementation scope.

## Selection from the 130 usage-dependent changes

These are the review row numbers in the original assessment. Eight changes
and one companion regression are adapted to this fork. The remaining 121
stay optional. No upstream branch or hosted dependency is required.

| Row | Origin | Behavior | Contributors |
| --- | --- | --- | --- |
| 83 | [0d10d6639](https://github.com/dagucloud/dagu/commit/0d10d6639b7267247a64b90865f83e4763eb0f93) | Restore missing queue entries on first read and periodically. | Afnan B.R., Yota Hamada |
| 89 | [d2a2c032c](https://github.com/dagucloud/dagu/commit/d2a2c032cd70af632a0b4aea9554d0916a0c20cc) | Exercise stale-index repair through list and paging operations. | Yota Hamada |
| 221 | [875397c16](https://github.com/dagucloud/dagu/commit/875397c160886c179cc9c72dc475db547fefa717) | Treat project directories literally in file queries and migrations. | Alex Castillo González, Claude Sonnet 5.6, Yota Hamada |
| 23 | [9852e1e50](https://github.com/dagucloud/dagu/commit/9852e1e50e19db7dfa6ca1ffde6e384e199d0c3a) | Validate workspace archive paths, file types and size limits. | Steven, Yota Hamada |
| 295 | [1c3d5f0fe](https://github.com/dagucloud/dagu/commit/1c3d5f0fe374ed19f9a4bf86093ed13365f5265d) | Include dependencies on child retry. Preserve the reviewed snapshot on approval resume. | Yota Hamada |
| 284 | [ac6bbb168](https://github.com/dagucloud/dagu/commit/ac6bbb16845082e4b2c7d2a96a9636a1f3a0c8ab) | Load inline children from the definition selected for execution. | Yota Hamada |
| 296 | [44a7df118](https://github.com/dagucloud/dagu/commit/44a7df11848e681f702b6e786ab7dcda6e636cfe) | Keep node steps on the same definition as their parent run. | Yota Hamada |
| 108 | [daecbf50c](https://github.com/dagucloud/dagu/commit/daecbf50c55790bdc92b8f723e867d423a66e4bb) | Check permissions and the identity of the decision target before applying run actions. | Yota Hamada |
| 400 | [66b016f87](https://github.com/dagucloud/dagu/commit/66b016f87823fde4fa54bf37842f8e0ca215203b) | Reconcile a manual update after a lost response without replaying it. | Yota Hamada |

## Attribution for the combined change

```text
Co-authored-by: Afnan B.R. <2102508519@svyasa-sas.edu.in>
Co-authored-by: Steven <15062343+751836594@users.noreply.github.com>
Co-authored-by: Yota Hamada <yohamta@gmail.com>
Co-authored-by: Md. Amdadul Bari Imad <amdadulbari@gmail.com>
Co-authored-by: Jiaxi Zhao <184365500+ToniAdreal@users.noreply.github.com>
Co-authored-by: Vladimir Babin <vovababin@gmail.com>
Co-authored-by: abdelrahmanwesamgad <283141937+abdelrahmanwesamgad@users.noreply.github.com>
Co-authored-by: Roman Basinschi <53190673+vjuux@users.noreply.github.com>
Co-authored-by: Alex Castillo González <82875882+pcbeingused33@users.noreply.github.com>
Co-authored-by: Claude Sonnet 5.6 <noreply@anthropic.com>
Co-authored-by: BASIL K AJI <basilajikarickal222@gmail.com>
Co-authored-by: happpy <zeroicey.hp@gmail.com>
Co-authored-by: happpy <zeroicey.hp@outlook.com>
Co-authored-by: Artur <145776561+arturict@users.noreply.github.com>
```
