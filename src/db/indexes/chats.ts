import { IndexDescription } from 'nanosaas/db'

export const chats: IndexDescription[] = [
	{ key: { ownerId: 1, updatedAt: -1 } },
]
