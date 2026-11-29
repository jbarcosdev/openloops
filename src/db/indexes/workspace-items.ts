import { IndexDescription } from 'nanosaas/db'

export const workspaceItems: IndexDescription[] = [
	{ key: { ownerId: 1, chatId: 1 } },
]
