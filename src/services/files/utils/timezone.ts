import type { ActorLike } from 'nanosaas/common'
import { resolveTimezone } from '@services/llmcalls/utils/usage-periods'

const known = (timezone?: string): string | undefined => timezone && resolveTimezone(timezone) === timezone ? timezone : undefined

// The timezone where a file is stored: the one the consumer passes, else the one of the preferences of the user
export const fileTimezone = (requested: string | undefined, actor?: ActorLike): string | undefined => known(requested) ?? known(actor?.profile?.preferences?.timezone?.ianaIdentifier)

// ISO 8601 with the offset of the timezone at that moment, such as 2026-12-21T22:00:00-05:00
export function localDate (date: Date | string, timezone: string): string {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset' }).formatToParts(new Date(date))
    const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find(entry => entry.type === type)!.value
    const offset = part('timeZoneName').replace('GMT', '') || '+00:00'

    return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}${offset}`
}
