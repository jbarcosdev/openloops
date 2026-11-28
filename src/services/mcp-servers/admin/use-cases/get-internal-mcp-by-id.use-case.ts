import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { Scope } from 'nanosaas/db'
import { McpServerProps } from '../../entities'
import { McpServerRepository } from '../../repositories'

export interface Params extends AdminParams {
    id: string
}

export type Output = McpServerProps | null

export class GetInternalMcpByIdUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params

        return await this.mcpServerRepository.findInternalById(id, params.scope ?? Scope.asAdmin(actor))
    }
}
