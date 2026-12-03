import { IndexDescription } from 'nanosaas/db'

export const spendingQuotas: IndexDescription[] = [
    { key: { enabled: 1, createdAt: 1 } },
]
