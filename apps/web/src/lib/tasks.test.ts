import { describe, expect, it } from 'vitest'
import { describeDue, groupTasks, summarize } from './tasks'
import { endOfDayISO } from './time'
import type { TaskPriority } from './types'

const ZONE = 'America/Jamaica'
// 10:00 on Thursday 3 December 2026 in Kingston.
const NOW = new Date('2026-12-03T15:00:00Z')

function task(id: string, due_at: string | null, priority: TaskPriority = 'normal', created_at = '2026-12-01T12:00:00Z') {
  return { id, due_at, priority, created_at }
}

describe('groupTasks', () => {
  const tasks = [
    task('someday-low', null, 'low'),
    task('tomorrow', endOfDayISO('2026-12-04', ZONE)),
    task('yesterday', endOfDayISO('2026-12-02', ZONE)),
    task('today-normal', endOfDayISO('2026-12-03', ZONE)),
    task('earlier-today', '2026-12-03T14:00:00Z'), // 09:00 local, already passed
    task('today-urgent', endOfDayISO('2026-12-03', ZONE), 'urgent'),
    task('someday-high', null, 'high'),
    task('last-week', endOfDayISO('2026-11-26', ZONE)),
  ]
  const groups = groupTasks(tasks, NOW, ZONE)
  const ids = (list: { id: string }[]) => list.map((t) => t.id)

  it('puts anything whose moment has passed in overdue, oldest first', () => {
    expect(ids(groups.overdue)).toEqual(['last-week', 'yesterday', 'earlier-today'])
  })
  it('sorts today by priority', () => {
    expect(ids(groups.today)).toEqual(['today-urgent', 'today-normal'])
  })
  it('keeps later days in coming up', () => {
    expect(ids(groups.upcoming)).toEqual(['tomorrow'])
  })
  it('sorts undated tasks by priority', () => {
    expect(ids(groups.someday)).toEqual(['someday-high', 'someday-low'])
  })
  it('judges "today" in the person’s own time zone', () => {
    // At 03:00 UTC on 4 Dec it is still 3 Dec (22:00) in Kingston but 4 Dec in London.
    // A session booked for 10:00 UTC on 4 Dec is tomorrow in Kingston, today in London.
    const late = new Date('2026-12-04T03:00:00Z')
    const t = task('session', '2026-12-04T10:00:00Z')
    expect(groupTasks([t], late, ZONE).upcoming).toHaveLength(1)
    expect(groupTasks([t], late, 'Europe/London').today).toHaveLength(1)
  })
})

describe('describeDue', () => {
  it('describes overdue work', () => {
    expect(describeDue(endOfDayISO('2026-12-02', ZONE), NOW, ZONE)).toEqual({ text: 'Due yesterday', tone: 'overdue' })
    expect(describeDue(endOfDayISO('2026-11-30', ZONE), NOW, ZONE)).toEqual({ text: '3 days overdue', tone: 'overdue' })
    expect(describeDue('2026-12-03T14:00:00Z', NOW, ZONE)).toEqual({ text: 'Was due today at 9:00 am', tone: 'overdue' })
  })
  it('describes today and the coming days', () => {
    expect(describeDue(endOfDayISO('2026-12-03', ZONE), NOW, ZONE)).toEqual({ text: 'Due today', tone: 'today' })
    expect(describeDue(endOfDayISO('2026-12-04', ZONE), NOW, ZONE)).toEqual({ text: 'Due tomorrow', tone: 'upcoming' })
    expect(describeDue(endOfDayISO('2026-12-07', ZONE), NOW, ZONE)).toEqual({ text: 'Due Monday', tone: 'upcoming' })
    expect(describeDue(endOfDayISO('2026-12-14', ZONE), NOW, ZONE)).toEqual({ text: 'Due 14 Dec', tone: 'upcoming' })
    expect(describeDue(endOfDayISO('2027-01-14', ZONE), NOW, ZONE)).toEqual({ text: 'Due 14 Jan 2027', tone: 'upcoming' })
  })
  it('shows a time only when one was set', () => {
    expect(describeDue('2026-12-03T20:30:00Z', NOW, ZONE).text).toBe('Due today at 3:30 pm')
  })
})

describe('summarize', () => {
  it('leads with what needs doing', () => {
    expect(summarize({ overdue: [1, 2], today: [1], upcoming: [], someday: [] })).toBe('2 overdue and 1 due today.')
    expect(summarize({ overdue: [], today: [1], upcoming: [], someday: [] })).toBe('1 due today.')
    expect(summarize({ overdue: [], today: [], upcoming: [1], someday: [] })).toBe('Nothing due today.')
    expect(summarize({ overdue: [], today: [], upcoming: [], someday: [] })).toBe('Nothing on the desk yet.')
  })
})
