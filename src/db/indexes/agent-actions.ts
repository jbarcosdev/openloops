import { IndexDescription } from 'nanosaas/db'

export const agentActions: IndexDescription[] = [
	{ key: { ownerId: 1, taskId: 1 } },
	{ key: { answerId: 1 }, sparse: true },
]
