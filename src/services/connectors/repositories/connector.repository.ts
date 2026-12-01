import { getDatabaseName } from 'nanosaas/common'
import { MongoRepository, QueryOptions, Scope } from 'nanosaas/db'
import { Connector, ConnectorAuth, ConnectorProps } from '../entities'

export interface ConnectorVisibility {
	organizationId?: string
	groupIds?: string[]
}

const MANAGED = ['name', 'url', 'type', 'auth', 'service', 'oauth', 'enabled', 'environment', 'groupIds', 'organizationId', 'trust', 'approvedHash', 'history', 'status', 'lastError']

const reveal = <T extends ConnectorProps | null>(doc: T): T => {
	if (!doc?.headersCipher) return doc

	const { headersCipher, ...rest } = doc

	return { ...rest, headers: JSON.parse(headersCipher) } as T
}

export class ConnectorRepository {
	public readonly _ = new MongoRepository<ConnectorProps>({
		database: getDatabaseName,
		collection: 'connectors',
		scoped: true,
		encrypted: ['headersCipher', 'oauth.clientSecret'],
	})

	public async create (connector: Connector, scope: Scope): Promise<Connector> {
		const { headers, ...json } = connector.toJSON()
		const payload = { ...json, ...(headers && Object.keys(headers).length ? { headersCipher: JSON.stringify(headers) } : {}) }
		const { _id, createdAt, createdBy } = await this._.createOne({ payload, scope })
		Object.assign(connector, { _id, createdAt, createdBy })

		return connector
	}

	public async update (connector: Connector, scope: Scope, options: { expectedVersion: number }): Promise<ConnectorProps | null> {
		const json = connector.toJSON() as Record<string, unknown>
		const set: Record<string, unknown> = {}
		const unset: Record<string, unknown> = {}

		for (const key of MANAGED) {
			if (json[key] === undefined) unset[key] = ''
			else set[key] = json[key]
		}

		if (connector.headers && Object.keys(connector.headers).length) set.headersCipher = JSON.stringify(connector.headers)
		else unset.headersCipher = ''

		return reveal(await this._.patchOne({ scope, where: { _id: connector._id }, set, unset, expectedVersion: options.expectedVersion }))
	}

	public async findById (id: string, scope: Scope): Promise<ConnectorProps | null> {
		return reveal(await this._.findOne({ scope, where: { _id: this._.parseId(id) } }))
	}

	public async findByName (name: string, scope: Scope): Promise<ConnectorProps | null> {
		return reveal(await this._.findOne({ scope, where: { name } }))
	}

	public async findPage (scope: Scope, options: QueryOptions, organizationId?: string): Promise<{ items: ConnectorProps[], hasMore: boolean }> {
		const { items, hasMore } = await this._.findManyPaginated({ scope, where: { ...(organizationId ? { organizationId: this._.parseId(organizationId) } : {}) } as any, options })

		return { items: items.map(reveal), hasMore }
	}

	public async deleteById (id: string, scope: Scope): Promise<number> {
		return await this._.deleteOne({ scope, where: { _id: this._.parseId(id) } })
	}

	public async findVisible (visibility: ConnectorVisibility): Promise<ConnectorProps[]> {
		const items = await this._.findAll({
			scope: Scope.system('Load the connectors that a person can see'),
			where: { enabled: true, $and: this.visibleTo(visibility) } as any,
			options: { sortBy: { createdAt: 1, _id: 1 } },
		})

		return items.map(reveal)
	}

	public async findVisibleById (id: string, visibility: ConnectorVisibility): Promise<ConnectorProps | null> {
		return reveal(await this._.findOne({
			scope: Scope.system('Check that a connector is still visible to a person'),
			where: { _id: this._.parseId(id), enabled: true, $and: this.visibleTo(visibility) } as any,
		}))
	}

	public async findForIntegration (filter: { id?: string, service?: string }): Promise<ConnectorProps | null> {
		return await this._.findOne({
			scope: Scope.system('Know the service and the client of the connector that an integration belongs to'),
			where: { ...(filter.id ? { _id: this._.parseId(filter.id) } : {}), ...(filter.service ? { service: filter.service } : {}), auth: { $in: [ConnectorAuth.API_KEY, ConnectorAuth.OAUTH] } } as any,
		})
	}

	public async listServices (): Promise<string[]> {
		const items = await this._.findAll({
			scope: Scope.system('List the services that the connectors connect through'),
			where: { auth: { $in: [ConnectorAuth.API_KEY, ConnectorAuth.OAUTH] } } as any,
			select: { _id: 1, service: 1 } as any,
		})

		return [...new Set(items.map(item => item.service).filter((service): service is string => Boolean(service)))]
	}

	private visibleTo ({ organizationId, groupIds }: ConnectorVisibility): Record<string, unknown>[] {
		const organization = organizationId ? { $or: [{ organizationId: null }, { organizationId: this._.parseId(organizationId) }] } : { organizationId: null }
		const groups = { $or: [{ groupIds: null }, ...(groupIds?.length ? [{ groupIds: { $in: groupIds } }] : [])] }

		return [organization, groups]
	}
}
