import { BaseUseCase } from 'nanosaas/common'
import { QueryOptions, Scope } from 'nanosaas/db'
import { ConnectorProps } from '../../entities'
import { ConnectorRepository } from '../../repositories'
import { AdminParams } from '../admin-params'
import { presentConnector } from '../connector-input'

export interface Params extends AdminParams {
    options?: QueryOptions
    organizationId?: string
}

export interface Output {
    items: ConnectorProps[]
    hasMore: boolean
}

export class ListConnectorsUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { options, actor, organizationId } = params
        const { page = 1, limit = 10 } = options || {}
        const { items, hasMore } = await this.connectorRepository.findPage(params.scope ?? Scope.asAdmin(actor), { page, limit, sortBy: { updatedAt: -1 } }, organizationId)

        return { items: items.map(presentConnector), hasMore }
    }
}
