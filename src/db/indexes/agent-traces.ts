import { IndexDescription } from 'nanosaas/db'

export const agentTraces: IndexDescription[] = [
	{ key: { ownerId: 1, chatId: 1 } },
	{ key: { answerId: 1 }, sparse: true },
	{ key: { createdAt: -1 } },
]
