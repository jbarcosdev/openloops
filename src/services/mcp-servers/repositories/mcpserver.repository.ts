import { ObjectId, MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { McpServer, McpServerProps } from '../entities'

const HEADERS = 'headers'

const external = <T extends object>(where: T): T => ({ ...where, internal: { $ne: true } }) as T

const reveal = <T extends McpServerProps | null>(doc: T): T => {
	if (!doc?.headersCipher) return doc

	const { headersCipher, ...rest } = doc

	return { ...rest, headers: JSON.parse(headersCipher) } as T
}

const withoutHeaders = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([path]) => path !== HEADERS && !path.startsWith(`${HEADERS}.`)))

export class McpServerRepository {
	public readonly _ = new MongoRepository<McpServerProps>({
		database: getDatabaseName,
		collection: 'mcp_servers',
		scoped: true,
		encrypted: ['headersCipher'],
	})

	public async create (mcpServer: McpServer, scope: Scope): Promise<McpServer> {
		const { headers, ...json } = mcpServer.toJSON()
		const payload = { ...json, ...(headers && Object.keys(headers).length ? { headersCipher: JSON.stringify(headers) } : {}) }
		const { _id, ownerId, createdAt, createdBy } = await this._.createOne({ payload, scope })
		Object.assign(mcpServer, { _id, ownerId, createdAt, createdBy })
		return mcpServer
	}

	public async update (mcpServer: McpServer, scope: Scope, options?: { expectedVersion?: number }): Promise<McpServerProps | null> {
		if (options && typeof options.expectedVersion !== 'number') throw new Error('[McpServerRepository] The expected version is required to check for conflicts')

		const patch = entityPatch(mcpServer)
		const headers = mcpServer.headers && Object.keys(mcpServer.headers).length ? { set: { headersCipher: JSON.stringify(mcpServer.headers) }, unset: { [HEADERS]: '' } } : { set: {}, unset: { headersCipher: '', [HEADERS]: '' } }

		return reveal(await this._.patchOne({ scope, where: { _id: mcpServer._id }, set: { ...withoutHeaders(patch.set), ...headers.set }, unset: { ...withoutHeaders(patch.unset), ...headers.unset }, expectedVersion: options?.expectedVersion }))
	}

	public async findById (id: string, scope: Scope): Promise<McpServerProps | null> {
		return reveal(await this._.findOne({ scope, where: external({ _id: this._.parseId(id) }) }))
	}

	public async findAllByOwner (ownerId: string, scope: Scope): Promise<McpServerProps[]> {
		const items = await this._.findAll({
			scope,
			where: { ownerId: new ObjectId(ownerId) },
			options: { sortBy: { createdAt: 1, _id: 1 } },
		})

		return items.map(reveal)
	}

	public async softDeleteById (id: string, scope: Scope): Promise<McpServerProps | null> {
		return reveal(await this._.softDelete({ scope, where: external({ _id: this._.parseId(id) }) }))
	}

	public async deleteById (id: string, scope: Scope): Promise<number> {
		return await this._.deleteOne({ scope, where: external({ _id: this._.parseId(id) }) })
	}

	public async findByProps (where: McpServerProps, scope: Scope, options?: QueryOptions): Promise<McpServerProps[]> {
		return (await this._.findMany({ scope, where, options })).map(reveal)
	}

	public async findInternalById (id: string, scope: Scope): Promise<McpServerProps | null> {
		return reveal(await this._.findOne({ scope, where: { _id: this._.parseId(id), internal: true } }))
	}

	public async findInternalByName (name: string, scope: Scope): Promise<McpServerProps | null> {
		return reveal(await this._.findOne({ scope, where: { name, internal: true } }))
	}

	public async findInternalPage (scope: Scope, options: QueryOptions): Promise<{ items: McpServerProps[], hasMore: boolean }> {
		const { items, hasMore } = await this._.findManyPaginated({ scope, where: { internal: true }, options })

		return { items: items.map(reveal), hasMore }
	}

	public async findActiveInternals (): Promise<McpServerProps[]> {
		const items = await this._.findAll({
			scope: Scope.system('Load the internal MCP servers of the solution'),
			where: { internal: true, enabled: true },
			options: { sortBy: { createdAt: 1, _id: 1 } },
		})

		return items.map(reveal)
	}

	public async deleteInternalById (id: string, scope: Scope): Promise<number> {
		return await this._.deleteOne({ scope, where: { _id: this._.parseId(id), internal: true } })
	}
}
