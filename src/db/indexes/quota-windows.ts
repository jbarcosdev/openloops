import { IndexDescription } from 'nanosaas/db'

export const quotaWindows: IndexDescription[] = [
    { key: { quotaId: 1, subject: 1 }, unique: true },
]
