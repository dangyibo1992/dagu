// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"context"
	"net/http"
	"slices"
	"time"

	"github.com/dagucloud/dagu/v2/api/v1"
	"github.com/dagucloud/dagu/v2/internal/backfill"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/dagucloud/dagu/v2/internal/persis"
	"github.com/dagucloud/dagu/v2/internal/service/scheduler"
)

type scheduleWindow struct {
	from, until time.Time
	remaining   int
}

func newScheduleWindow(start, end *time.Time) (*scheduleWindow, error) {
	if start == nil && end == nil {
		return nil, nil
	}
	if start == nil || end == nil || !start.Before(*end) || end.Sub(*start) > 32*24*time.Hour {
		return nil, &Error{HTTPStatus: http.StatusBadRequest, Code: api.ErrorCodeBadRequest, Message: "scheduleFrom and scheduleUntil must span at most 32 days in ascending order"}
	}
	return &scheduleWindow{*start, *end, 50000}, nil
}

// Only enrich the already authorized, paginated list. No history is inferred
// from today's cron expression.
func (a *API) projectStarts(ctx context.Context, w *scheduleWindow, out *api.DAGFile, item persis.DAGListItem, now time.Time) {
	dag := item.DAG
	if inLibraryScope(ctx) || len(dag.Schedule) == 0 {
		return
	}
	incomplete := true
	if len(out.Errors) > 0 || ctx.Err() != nil || w.remaining == 0 {
		out.ScheduleIncomplete = &incomplete
		return
	}
	sched, err := a.slotSchedule(ctx, item.ID, dag)
	if err != nil {
		out.ScheduleIncomplete = &incomplete
		return
	}
	if w.from.Before(now) && a.periodStore != nil && canMissSlots(dag) {
		periods, e := undismissedPeriods(ctx, a.periodStore.Ended, item.ID)
		if e != nil {
			out.ScheduleIncomplete = &incomplete
		} else if len(periods) > 0 {
			times := backfill.MissedFires(dag, sched, periods, scheduler.CatchupAfterOutage(dag, a.config.Queues.Enabled), a.dagFirstSeen(ctx, dag.Name), now)
			var missed []int64
			for _, at := range times {
				if !at.Before(w.from) && at.Before(w.until) && at.Before(now) {
					if w.remaining == 0 {
						out.ScheduleIncomplete = &incomplete
						break
					}
					missed = append(missed, at.Unix())
					w.remaining--
				}
			}
			if len(missed) > 0 {
				out.MissedStarts = &missed
			}
		}
	}
	if item.Suspended || dag.Disabled || out.NextRun == nil || !now.Before(w.until) {
		return
	}
	start := w.from
	if start.Before(now) {
		start = now
	}
	projectionStart := start
	if start.Before(*out.NextRun) {
		start = *out.NextRun
	}
	planned, more := plannedTimes(sched, start, w.until, w.remaining)
	if more {
		out.ScheduleIncomplete = &incomplete
	}
	w.remaining -= len(planned)
	out.PlannedStarts = &planned
	if !more && w.remaining > 0 {
		skipped, truncated := calendarExclusions(sched, projectionStart, w.until, w.remaining+len(planned))
		if truncated {
			out.ScheduleIncomplete = &incomplete
		}
		if len(skipped) > w.remaining {
			skipped = skipped[:w.remaining]
			out.ScheduleIncomplete = &incomplete
		}
		if len(skipped) > 0 {
			out.CalendarSkippedStarts = &skipped
			w.remaining -= len(skipped)
		}
	} else if w.remaining == 0 {
		out.ScheduleIncomplete = &incomplete
	}
}

func plannedTimes(s backfill.SlotSchedule, start, until time.Time, limit int) ([]int64, bool) {
	times, more := ir.ScheduleFiresBetween(s.Schedules, s.Profile, s.Location, start, until.Add(-time.Nanosecond), limit)
	result := make([]int64, 0, len(times))
	for _, at := range times {
		result = append(result, at.Unix())
	}
	for _, rule := range s.Schedules {
		if !rule.IsOneOff() || rule.Profile != "" && rule.Profile != s.Profile {
			continue
		}
		if at := rule.Next(start.Add(-time.Nanosecond)); !at.IsZero() && at.Before(until) {
			result = append(result, at.Unix())
		}
	}
	slices.Sort(result)
	result = slices.Compact(result)
	return result[:min(len(result), limit)], more || len(result) > limit
}

// Compare the union of active start rules with and without calendar filters.
// A time allowed by any other rule is not an exclusion. Only project future
// dates; current calendars cannot explain historical absences.
func calendarExclusions(s backfill.SlotSchedule, start, until time.Time, limit int) ([]int64, bool) {
	raw := s
	raw.Schedules = slices.Clone(s.Schedules)
	changed := false
	for i := range raw.Schedules {
		rule := &raw.Schedules[i]
		if _, ok := rule.BoundCalendar(); !ok || rule.Profile != "" && rule.Profile != s.Profile {
			continue
		}
		base, err := ir.ParseScheduleValue(rule.Expression, ir.ScheduleParseOptions{})
		if err != nil {
			return nil, true
		}
		base.Profile = rule.Profile
		*rule = base
		changed = true
	}
	if !changed {
		return nil, false
	}
	candidates, more := plannedTimes(raw, start, until, limit)
	if len(candidates) == 0 {
		return nil, more
	}
	actual, truncated := plannedTimes(s, start, until, limit)
	if truncated {
		return nil, true
	}
	return slices.DeleteFunc(candidates, func(at int64) bool { _, ok := slices.BinarySearch(actual, at); return ok }), more
}
