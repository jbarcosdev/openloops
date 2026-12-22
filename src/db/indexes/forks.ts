import { IndexDescription } from 'nanosaas/db'

export const forks: IndexDescription[] = [
	{ key: { parentChatId: 1, status: 1, createdAt: 1 } },
	{ key: { groupId: 1 } },
	{ key: { status: 1, lockedUntil: 1 } },
	{ key: { parentChatId: 1, key: 1 }, unique: true, partialFilterExpression: { key: { $exists: true } } },
	{ key: { parentChatId: 1, slot: 1 }, unique: true, partialFilterExpression: { status: 'running' } },
]
