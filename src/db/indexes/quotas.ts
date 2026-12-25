import { IndexDescription } from 'nanosaas/db'

export const quotas: IndexDescription[] = [
    { key: { enabled: 1, createdAt: 1 } },
    // One quota for the same people: deleted ones do not count
    { key: { mode: 1, 'target.type': 1, 'target.id': 1 }, unique: true, partialFilterExpression: { deletedAt: null } },
]
