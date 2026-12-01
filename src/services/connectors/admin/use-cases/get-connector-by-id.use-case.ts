import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ConnectorProps } from '../../entities'
import { ConnectorRepository } from '../../repositories'
import { AdminParams } from '../admin-params'
import { presentConnector } from '../connector-input'

export interface Params extends AdminParams {
    id: string
}

export type Output = ConnectorProps | null

export class GetConnectorByIdUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const connector = await this.connectorRepository.findById(id, params.scope ?? Scope.asAdmin(actor))

        return connector ? presentConnector(connector) : null
    }
}
