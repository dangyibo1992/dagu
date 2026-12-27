# Program-reported step progress

Implemented for [fork issue #1](https://github.com/dangyibo1992/dagu/issues/1).
The [operator guide](../../docs/automation/step-progress.md) defines the V1
line protocol, limits, examples, recovery and log API.

A maintenance step can keep a temporary machine alive across provisioning,
patching and verification. A phase describes work inside that step. Only the
executor decides its result. A failed phase can coexist with a successful
step, and a successful phase with a failed step. No phase can schedule work,
trigger a retry, change a dependency or supply markup or an action to the UI.

The identity is a run attempt, a step, its local execution number and a
server-assigned sequence. A retry or repeat using the same log gets its own
execution number. A manual retry writing a new attempt directory starts at
one. Old records remain readable without migration or a scan of old logs.
Distributed transport and per-item views inside foreach are outside V1.
