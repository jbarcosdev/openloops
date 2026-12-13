import { IndexDescription } from 'nanosaas/db'

export const memories: IndexDescription[] = [
    { key: { ownerId: 1, organizationId: 1, key: 1 }, unique: true },
]
