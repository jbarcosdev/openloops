import { BaseUseCase } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { Connector, ConnectorAuth, ConnectorProps, isManagedByApplication } from '../../entities'
import { ConnectorRepository } from '../../repositories'
import { ConnectorCredentialError, resolveConnectorHeaders } from '../../credentials'
import { AdminParams } from '../admin-params'
import { presentConnector } from '../connector-input'

export interface Params extends AdminParams {
    id: string
}

export type Output = ConnectorProps

export class ApproveConnectorUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly connectorRepository = new ConnectorRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)
        const existing = await this.connectorRepository.findById(id, scope)

        if (!existing) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        if (existing.auth === ConnectorAuth.USER_SESSION) this.throwHttpError({ statusCode: 400, errorMessage: 'A connector that uses the session of the user follows the tools of its server and cannot be approved' })

        if (isManagedByApplication(existing)) this.throwHttpError({ statusCode: 400, errorMessage: 'A connector whose connections are given by the application follows the tools of its server and cannot be approved' })

        const connector = Connector.fromJSON({ ...existing, _id: id })
        const manifest = await this.read(connector, actor)

        connector.addManifest(manifest)
        connector.approve(manifest.hash)

        const result = await this.connectorRepository.update(connector, scope, { expectedVersion: existing.__v as number })

        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return presentConnector(result)
    }

    private async read (connector: Connector, actor: Params['actor']) {
        try {
            const headers = await resolveConnectorHeaders({ id: String(connector._id), headers: connector.headers, auth: connector.auth, service: connector.service }, actor as any)

            return await connector.asServer(headers).fetchManifest()
        } catch (error: any) {
            if (error instanceof ConnectorCredentialError) this.throwHttpError({ statusCode: 409, errorMessage: `The credential of the connector is not usable (${error.failure}): connect your own account first` })

            this.throwHttpError({ statusCode: 502, errorMessage: 'The connector could not be reached to read its tools' })
        }
    }
}
