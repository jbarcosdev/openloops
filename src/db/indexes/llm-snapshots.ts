import { IndexDescription } from 'nanosaas/db'

export const llmSnapshots: IndexDescription[] = [
	{ key: { hash: 1 }, unique: true },
]
