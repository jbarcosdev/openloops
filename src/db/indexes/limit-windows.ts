import { IndexDescription } from 'nanosaas/db'

export const limitWindows: IndexDescription[] = [
    { key: { limitId: 1, subject: 1 }, unique: true },
]
