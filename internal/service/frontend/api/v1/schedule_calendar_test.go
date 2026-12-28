// SPDX-License-Identifier: GPL-3.0-or-later
package api

import (
	"github.com/dagucloud/dagu/v2/internal/backfill"
	"github.com/dagucloud/dagu/v2/internal/ir"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestScheduleCalendar(t *testing.T) {
	start := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(0, 0, 4)
	_, err := newScheduleWindow(&end, &start)
	require.Error(t, err)
	_, err = newScheduleWindow(nil, &end)
	require.Error(t, err)
	far := start.AddDate(0, 2, 0)
	_, err = newScheduleWindow(&start, &far)
	require.Error(t, err)
	rule, err := ir.ParseScheduleValue("0 0 * * *", ir.ScheduleParseOptions{})
	require.NoError(t, err)
	cal, _ := ir.BuiltinCalendar("weekdays")
	rule.Calendar = "weekdays"
	require.NoError(t, rule.BindCalendar(cal))
	sched := backfill.SlotSchedule{Schedules: []ir.Schedule{rule}, Location: time.UTC}
	skipped, truncated := calendarExclusions(sched, start, end, 10)
	require.False(t, truncated)
	require.Equal(t, []int64{start.AddDate(0, 0, 1).Unix(), start.AddDate(0, 0, 2).Unix()}, skipped)
	saturday, err := ir.ParseScheduleValue("0 0 * * 6", ir.ScheduleParseOptions{})
	require.NoError(t, err)
	mixed := sched
	mixed.Schedules = []ir.Schedule{rule, saturday}
	skipped, truncated = calendarExclusions(mixed, start, end, 10)
	require.False(t, truncated)
	require.Equal(t, []int64{start.AddDate(0, 0, 2).Unix()}, skipped)
	require.True(t, sched.Schedules[0].HasCalendar())
	times, more := plannedTimes(sched, start, end, 3)
	require.Equal(t, []int64{start.Unix(), start.AddDate(0, 0, 3).Unix()}, times)
	require.False(t, more)
	times, more = plannedTimes(sched, start, end, 1)
	require.Len(t, times, 1)
	require.True(t, more)
}
