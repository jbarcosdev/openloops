import { IndexDescription } from 'nanosaas/db'

export const connectors: IndexDescription[] = [
	{ key: { name: 1 }, unique: true },
	{ key: { organizationId: 1 } },
	{ key: { service: 1 }, sparse: true },
]
