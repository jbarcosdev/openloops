import { IndexDescription } from 'nanosaas/db'

export const mcpServers: IndexDescription[] = [
	{ key: { ownerId: 1 } },
	{ key: { name: 1 }, unique: true, partialFilterExpression: { internal: true } },
]
