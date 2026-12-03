import { addDays, LimitPeriod, resolveLimitRange } from '@services/llmcalls/utils/usage-periods'
import { LimitWindow, LimitWindowType } from '../entities'

export const MS_PER_HOUR = 60 * 60 * 1000

export const MS_PER_DAY = 24 * MS_PER_HOUR

export interface WindowRange {
    from?: Date
    to?: Date
    resetsAt?: Date
    starts?: Date
    expired?: boolean
}

const offsetAt = (instant: number, timezone: string): number => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(instant))
    const read = (type: string) => Number(parts.find(part => part.type === type)?.value)

    return Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second')) - Math.floor(instant / 1000) * 1000
}

export const startOfDayIn = (day: string, timezone: string): Date => {
    const wall = Date.parse(`${day}T00:00:00Z`)
    const guess = wall - offsetAt(wall, timezone)

    return new Date(wall - offsetAt(guess, timezone))
}

const calendarRange = (period: LimitPeriod, timezone: string, now: Date): WindowRange => {
    const { from, to } = resolveLimitRange(period, timezone, now)
    const end = startOfDayIn(addDays(to, 1), timezone)

    return { from: startOfDayIn(from, timezone), to: end, resetsAt: end }
}

export function resolveWindowRange (window: LimitWindow, startedAt: Date | undefined, timezone: string, now: Date): WindowRange {
    if (window.type === LimitWindowType.DAY) return calendarRange('day', timezone, now)
    if (window.type === LimitWindowType.WEEK) return calendarRange('week', timezone, now)
    if (window.type === LimitWindowType.MONTH) return calendarRange('month', timezone, now)

    if (window.type === LimitWindowType.HOURS) {
        const length = window.hours! * MS_PER_HOUR
        const active = startedAt && now.getTime() < startedAt.getTime() + length

        if (!active) return { starts: now }

        return { from: startedAt, resetsAt: new Date(startedAt.getTime() + length) }
    }

    if (!startedAt) return { starts: now }

    const expiresAt = window.expiresInDays ? new Date(startedAt.getTime() + window.expiresInDays * MS_PER_DAY) : undefined

    return { from: startedAt, ...(expiresAt ? { resetsAt: expiresAt, expired: now >= expiresAt } : {}) }
}
