import { BaseUseCase } from 'nanosaas/common'
import { Scope, VersionConflictError } from 'nanosaas/db'
import { Connector, ConnectorProps } from '../../entities'
import { ConnectorRepository } from '../../repositories'
import { AdminParams } from '../admin-params'
import { changesEndpoint, cleanConnector, ConnectorInput, presentConnector } from '../connector-input'
import { leavesConnectorOpen, NEEDS_RECIPIENTS } from '../shared-with'

export interface Params extends AdminParams {
    id: string
    payload?: ConnectorInput & { __v?: number }
}

export type Output = ConnectorProps

export class UpdateConnectorUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, payload, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)

        if (!payload || Object.keys(payload).length === 0) this.throwHttpError({ statusCode: 400, errorMessage: 'Payload is required for updating a connector' })

        const existing = await this.connectorRepository.findById(id, scope)

        if (!existing) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
        if (payload.__v !== undefined && payload.__v !== existing.__v) throw new VersionConflictError()

        const { __v, ...input } = payload
        const clean = cleanConnector(input, message => this.throwHttpError({ statusCode: 400, errorMessage: message }), existing)

        if (await leavesConnectorOpen(clean)) this.throwHttpError({ statusCode: 400, errorMessage: NEEDS_RECIPIENTS })

        const taken = clean.name !== existing.name ? await this.connectorRepository.findByName(clean.name!, scope, id) : null

        if (taken) this.throwHttpError({ statusCode: 409, errorMessage: `There is already a connector named "${taken.name}"` })

        const connector = Connector.fromJSON({ ...clean, _id: id, trust: existing.trust, approvedHash: existing.approvedHash, history: existing.history, status: existing.status, lastError: existing.lastError })

        if (existing.trust && changesEndpoint(clean, existing)) connector.lockForNewEndpoint()

        const result = await this.connectorRepository.update(connector, scope, { expectedVersion: existing.__v as number })

        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return presentConnector(result)
    }
}
