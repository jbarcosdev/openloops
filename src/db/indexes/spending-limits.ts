import { IndexDescription } from 'nanosaas/db'

export const spendingLimits: IndexDescription[] = [
    { key: { enabled: 1, createdAt: 1 } },
]
