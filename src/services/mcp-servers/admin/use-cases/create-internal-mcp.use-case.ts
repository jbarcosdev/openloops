import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { Scope } from 'nanosaas/db'
import { McpServer, McpServerProps } from '../../entities'
import { McpServerRepository } from '../../repositories'
import { cleanManagedScope, ManagedScope } from '../managed-params'

export interface Params extends AdminParams {
    payload?: Pick<McpServerProps, 'name' | 'url' | 'headers' | 'enabled' | 'environment'> & Pick<ManagedScope, 'groupIds'> & { organizationId?: string, credential?: McpServerProps['credential'] }
}

export type Output = McpServerProps

export class CreateInternalMcpUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)

        if (!payload?.name || !payload?.url) this.throwHttpError({ statusCode: 400, errorMessage: 'An internal MCP needs a name and a url' })

        if (await this.mcpServerRepository.findInternalByName(payload.name, scope)) {
            this.throwHttpError({ statusCode: 409, errorMessage: `There is already an internal MCP named "${payload.name}"` })
        }

        const { name, url, headers, enabled, environment } = payload
        const managed = cleanManagedScope(payload, message => this.throwHttpError({ statusCode: 400, errorMessage: message }))
        const mcpServer = McpServer.fromJSON({ name, url, headers, enabled, environment, type: 'http', ...(managed.organizationId ? { organizationId: managed.organizationId } : {}), ...(managed.groupIds?.length ? { groupIds: managed.groupIds } : {}), ...(managed.credential ? { credential: managed.credential } : {}) }).initializeInternal()

        await this.mcpServerRepository.create(mcpServer, scope)

        return mcpServer.toJSON()
    }
}
