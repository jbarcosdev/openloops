import { IndexDescription } from 'nanosaas/db'

const UNUSED_RATE_TTL_SECONDS = 30 * 24 * 60 * 60

export const exchangeRates: IndexDescription[] = [
    { key: { from: 1, to: 1 }, unique: true },
    { key: { fetchedAt: 1 }, expireAfterSeconds: UNUSED_RATE_TTL_SECONDS },
]
