import { ObjectId, MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { entityPatch, getDatabaseName } from 'nanosaas/common'
import { McpServer, McpServerProps } from '../entities'

const WHOLE = ['headers', 'credential', 'groupIds']

export interface McpVisibility {
	organizationId?: string
	groupIds?: string[]
}

const external = <T extends object>(where: T): T => ({ ...where, internal: { $ne: true } }) as T

const reveal = <T extends McpServerProps | null>(doc: T): T => {
	if (!doc?.headersCipher) return doc

	const { headersCipher, ...rest } = doc

	return { ...rest, headers: JSON.parse(headersCipher) } as T
}

const withoutWhole = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([path]) => !WHOLE.some(name => path === name || path.startsWith(`${name}.`))))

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
		const hasHeaders = Boolean(mcpServer.headers && Object.keys(mcpServer.headers).length)
		const set: Record<string, unknown> = {
			...withoutWhole(patch.set),
			...(hasHeaders ? { headersCipher: JSON.stringify(mcpServer.headers) } : {}),
			...(mcpServer.credential ? { credential: mcpServer.credential } : {}),
			...(mcpServer.groupIds?.length ? { groupIds: mcpServer.groupIds } : {}),
		}
		const unset: Record<string, unknown> = {
			...withoutWhole(patch.unset),
			headers: '',
			...(hasHeaders ? {} : { headersCipher: '' }),
			...(mcpServer.credential ? {} : { credential: '' }),
			...(mcpServer.groupIds?.length ? {} : { groupIds: '' }),
			...(mcpServer.organizationId ? {} : { organizationId: '' }),
		}

		return reveal(await this._.patchOne({ scope, where: { _id: mcpServer._id }, set, unset, expectedVersion: options?.expectedVersion }))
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

	public async findInternalPage (scope: Scope, options: QueryOptions, organizationId?: string): Promise<{ items: McpServerProps[], hasMore: boolean }> {
		const { items, hasMore } = await this._.findManyPaginated({ scope, where: { internal: true, ...(organizationId ? { organizationId: this._.parseId(organizationId) } : {}) } as any, options })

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

	public async findVisibleInternals (visibility: McpVisibility): Promise<McpServerProps[]> {
		const items = await this._.findAll({
			scope: Scope.system('Load the internal MCP servers that a person can see'),
			where: { internal: true, enabled: true, $and: this.visibleTo(visibility) } as any,
			options: { sortBy: { createdAt: 1, _id: 1 } },
		})

		return items.map(reveal)
	}

	public async findVisibleInternalById (id: string, visibility: McpVisibility): Promise<McpServerProps | null> {
		return reveal(await this._.findOne({
			scope: Scope.system('Check that an internal MCP server is still visible to a person'),
			where: { _id: this._.parseId(id), internal: true, enabled: true, $and: this.visibleTo(visibility) } as any,
		}))
	}

	public async deleteInternalById (id: string, scope: Scope): Promise<number> {
		return await this._.deleteOne({ scope, where: { _id: this._.parseId(id), internal: true } })
	}

	private visibleTo ({ organizationId, groupIds }: McpVisibility): Record<string, unknown>[] {
		const organization = organizationId ? { $or: [{ organizationId: null }, { organizationId: this._.parseId(organizationId) }] } : { organizationId: null }
		const groups = { $or: [{ groupIds: null }, ...(groupIds?.length ? [{ groupIds: { $in: groupIds } }] : [])] }

		return [organization, groups]
	}
}
