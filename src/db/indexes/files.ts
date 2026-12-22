import { IndexDescription } from 'nanosaas/db'

export const files: IndexDescription[] = [
    { key: { ownerId: 1, organizationId: 1 } },
    { key: { expiresAt: 1 }, sparse: true },
    { key: { status: 1, createdAt: 1 } },
]
