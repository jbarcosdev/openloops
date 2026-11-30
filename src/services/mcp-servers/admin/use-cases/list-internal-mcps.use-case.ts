import { QueryOptions, Scope } from 'nanosaas/db'
import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { McpServerProps } from '../../entities'
import { McpServerRepository } from '../../repositories'

export interface Params extends AdminParams {
    options?: QueryOptions
    organizationId?: string
}

export interface Output {
    items: McpServerProps[]
    hasMore: boolean
}

export class ListInternalMcpsUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { options, actor, organizationId } = params
        const { page = 1, limit = 10 } = options || {}

        return await this.mcpServerRepository.findInternalPage(params.scope ?? Scope.asAdmin(actor), { page, limit, sortBy: { updatedAt: -1 } }, organizationId)
    }
}
