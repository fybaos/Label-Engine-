import type { Task, TaskPriority, TaskStatus } from './types'
import { dayKey, daysBetween, formatClock, isEndOfDay } from './time'

export type DueTone = 'overdue' | 'today' | 'upcoming'

export interface TaskGroups<T> {
  overdue: T[]
  today: T[]
  upcoming: T[]
  someday: T[]
}

type Groupable = Pick<Task, 'due_at' | 'priority' | 'created_at'>

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }

export const STATUS_LABELS: Record<TaskStatus, string> = {
  open: 'To do',
  in_progress: 'In progress',
  waiting: 'Waiting on someone',
  done: 'Done',
  cancelled: 'Cancelled',
}

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
}

function due(t: Groupable): number {
  return t.due_at ? new Date(t.due_at).getTime() : Number.POSITIVE_INFINITY
}

function byPriority(a: Groupable, b: Groupable): number {
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
}

function byDue(a: Groupable, b: Groupable): number {
  return due(a) - due(b)
}

function byCreated(a: Groupable, b: Groupable): number {
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
}

/**
 * Overdue: the due moment has passed. Today: still ahead, same calendar day.
 * Coming up: a later day. No date: someday.
 */
export function groupTasks<T extends Groupable>(tasks: readonly T[], now: Date, timeZone: string): TaskGroups<T> {
  const groups: TaskGroups<T> = { overdue: [], today: [], upcoming: [], someday: [] }
  const today = dayKey(now, timeZone)
  for (const task of tasks) {
    if (!task.due_at) {
      groups.someday.push(task)
      continue
    }
    const at = new Date(task.due_at)
    if (at.getTime() < now.getTime()) groups.overdue.push(task)
    else if (dayKey(at, timeZone) === today) groups.today.push(task)
    else groups.upcoming.push(task)
  }
  groups.overdue.sort((a, b) => byDue(a, b) || byPriority(a, b))
  groups.today.sort((a, b) => byPriority(a, b) || byDue(a, b))
  groups.upcoming.sort((a, b) => byDue(a, b) || byPriority(a, b))
  groups.someday.sort((a, b) => byPriority(a, b) || byCreated(a, b))
  return groups
}

/** A short, plain description of when something is due. */
export function describeDue(dueAt: string, now: Date, timeZone: string): { text: string; tone: DueTone } {
  const at = new Date(dueAt)
  const days = daysBetween(dayKey(now, timeZone), dayKey(at, timeZone))
  const clock = isEndOfDay(at, timeZone) ? '' : ` at ${formatClock(at, timeZone)}`

  if (at.getTime() < now.getTime()) {
    if (days === 0) return { text: `Was due today${clock}`, tone: 'overdue' }
    if (days === -1) return { text: 'Due yesterday', tone: 'overdue' }
    return { text: `${-days} days overdue`, tone: 'overdue' }
  }
  if (days === 0) return { text: `Due today${clock}`, tone: 'today' }
  if (days === 1) return { text: `Due tomorrow${clock}`, tone: 'upcoming' }
  if (days < 7) {
    const weekday = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long' }).format(at)
    return { text: `Due ${weekday}${clock}`, tone: 'upcoming' }
  }
  const sameYear = dayKey(now, timeZone).slice(0, 4) === dayKey(at, timeZone).slice(0, 4)
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(at)
  return { text: `Due ${date}`, tone: 'upcoming' }
}

export function isOpen(status: TaskStatus): boolean {
  return status === 'open' || status === 'in_progress' || status === 'waiting'
}

/** One sentence for the top of Today, e.g. "2 overdue and 1 due today." */
export function summarize(groups: TaskGroups<unknown>): string {
  const bits: string[] = []
  if (groups.overdue.length) bits.push(`${groups.overdue.length} overdue`)
  if (groups.today.length) bits.push(`${groups.today.length} due today`)
  if (!bits.length) {
    const later = groups.upcoming.length + groups.someday.length
    return later ? 'Nothing due today.' : 'Nothing on the desk yet.'
  }
  return `${bits.join(' and ')}.`.replace(/^./, (c) => c.toUpperCase())
}
