import { IndexDescription } from 'nanosaas/db'

export const agentTasks: IndexDescription[] = [
	{ key: { ownerId: 1, chatId: 1 } },
]
