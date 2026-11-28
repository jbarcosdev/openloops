import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { Scope } from 'nanosaas/db'
import { McpServerRepository } from '../../repositories'

export interface Params extends AdminParams {
    id: string
}

export interface Output {
    deletedCount: number
}

export class DeleteInternalMcpUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        if (!id) throw new Error('Missing id')

        const deletedCount = await this.mcpServerRepository.deleteInternalById(id, params.scope ?? Scope.asAdmin(actor))
        if (!deletedCount) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return { deletedCount }
    }
}
