import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { Connector, ConnectorProps } from '../../entities'
import { ConnectorRepository } from '../../repositories'
import { AdminParams } from '../admin-params'
import { cleanConnector, ConnectorInput, presentConnector } from '../connector-input'
import { leavesConnectorOpen, NEEDS_RECIPIENTS } from '../shared-with'

export interface Params extends AdminParams {
    payload?: ConnectorInput
}

export type Output = ConnectorProps

export class CreateConnectorUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)

        const clean = cleanConnector(payload ?? {}, message => this.throwHttpError({ statusCode: 400, errorMessage: message }))

        if (await leavesConnectorOpen(clean)) this.throwHttpError({ statusCode: 400, errorMessage: NEEDS_RECIPIENTS })

        const taken = await this.connectorRepository.findByName(clean.name!, scope)

        if (taken) this.throwHttpError({ statusCode: 409, errorMessage: `There is already a connector named "${taken.name}"` })

        const connector = Connector.fromJSON(clean)

        await this.connectorRepository.create(connector, scope)

        return presentConnector(connector)
    }
}
