import { fileTimezone, localDate } from '@services/files/utils/timezone'

describe('the timezone of a file', () => {
    const actor = { profile: { preferences: { timezone: { ianaIdentifier: 'Europe/London' } } } } as any

    it('prefers the one passed, else the one of the preferences, else none', () => {
        expect(fileTimezone('America/Bogota', actor)).toBe('America/Bogota')
        expect(fileTimezone('Mars/Olympus', actor)).toBe('Europe/London')
        expect(fileTimezone(undefined, {} as any)).toBeUndefined()
    })

    it('writes the local time with its offset, also across the day and in UTC', () => {
        expect(localDate('2026-12-22T03:00:00Z', 'America/Bogota')).toBe('2026-12-21T22:00:00-05:00')
        expect(localDate('2026-07-01T23:30:00Z', 'Europe/London')).toBe('2026-07-02T00:30:00+01:00')
        expect(localDate('2026-12-22T03:00:00Z', 'UTC')).toBe('2026-12-22T03:00:00+00:00')
    })
})
