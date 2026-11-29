import { IndexDescription } from 'nanosaas/db'

export const agentTraces: IndexDescription[] = [
	{ key: { ownerId: 1, chatId: 1 } },
]
