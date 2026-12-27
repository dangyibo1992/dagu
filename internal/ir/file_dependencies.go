// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package ir

// HasFileDependencies includes handlers, nested loops and inline DAGs.
func (dag *DAG) HasFileDependencies() bool {
	var found bool
	dag.WalkFileSteps(func(step *Step) { found = found || len(step.Dependencies) > 0 })
	return found
}

// WalkFileSteps visits every step contributing files to the dispatched workspace.
func (dag *DAG) WalkFileSteps(visit func(*Step)) {
	if dag == nil {
		return
	}
	var collect func(*Step)
	collect = func(step *Step) {
		if step == nil {
			return
		}
		visit(step)
		if step.Foreach != nil {
			for i := range step.Foreach.Steps {
				collect(&step.Foreach.Steps[i])
			}
		}
	}
	for i := range dag.Steps {
		collect(&dag.Steps[i])
	}
	for _, handler := range []*Step{
		dag.HandlerOn.Init,
		dag.HandlerOn.Failure,
		dag.HandlerOn.Success,
		dag.HandlerOn.Abort,
		dag.HandlerOn.Exit,
		dag.HandlerOn.Wait,
	} {
		collect(handler)
	}
	for _, localDAG := range dag.LocalDAGs {
		localDAG.WalkFileSteps(visit)
	}
}
