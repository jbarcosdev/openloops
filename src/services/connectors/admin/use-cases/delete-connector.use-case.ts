import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ConnectorRepository } from '../../repositories'
import { AdminParams } from '../admin-params'

export interface Params extends AdminParams {
    id: string
}

export interface Output {
    deletedCount: number
}

export class DeleteConnectorUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        if (!id) throw new Error('Missing id')

        const deletedCount = await this.connectorRepository.deleteById(id, params.scope ?? Scope.asAdmin(actor))
        if (!deletedCount) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return { deletedCount }
    }
}
