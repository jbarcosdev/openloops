import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { Scope, VersionConflictError } from 'nanosaas/db'
import { McpCredential, McpServer, McpServerProps } from '../../entities'
import { McpServerRepository } from '../../repositories'
import { cleanManagedScope } from '../managed-params'

export interface Params extends AdminParams {
    id: string
    payload?: Pick<McpServerProps, 'name' | 'url' | 'headers' | 'enabled' | 'environment' | 'groupIds' | '__v'> & { organizationId?: string | null, credential?: McpCredential | null }
}

export type Output = McpServerProps

const sameCredential = (a?: McpCredential, b?: McpCredential): boolean => a?.integrationId === b?.integrationId && a?.service === b?.service

export class UpdateInternalMcpUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, payload, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)

        if (!payload || Object.keys(payload).length === 0) this.throwHttpError({ statusCode: 400, errorMessage: 'Payload is required for updating an internal MCP' })

        const existing = await this.mcpServerRepository.findInternalById(id, scope)

        if (!existing) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })
        if (payload.__v !== undefined && payload.__v !== existing.__v) throw new VersionConflictError()

        if (payload.name !== undefined && payload.name !== existing.name) {
            if (!payload.name) this.throwHttpError({ statusCode: 400, errorMessage: 'An internal MCP needs a name and a url' })
            if (await this.mcpServerRepository.findInternalByName(payload.name, scope)) {
                this.throwHttpError({ statusCode: 409, errorMessage: `There is already an internal MCP named "${payload.name}"` })
            }
        }

        if (payload.url !== undefined && !payload.url) this.throwHttpError({ statusCode: 400, errorMessage: 'An internal MCP needs a name and a url' })

        const { name, url, headers, enabled, environment } = payload
        const managed = cleanManagedScope(payload, message => this.throwHttpError({ statusCode: 400, errorMessage: message }), { organizationId: payload.organizationId === undefined ? existing.organizationId : payload.organizationId })
        const organizationId = managed.organizationId === undefined ? existing.organizationId : managed.organizationId ?? undefined
        const groupIds = managed.groupIds === undefined ? existing.groupIds : managed.groupIds.length ? managed.groupIds : undefined
        const credential = managed.credential === undefined ? existing.credential : managed.credential ?? undefined

        const mcpServer = McpServer.fromJSON({ ...existing, ...(name !== undefined && { name }), ...(url !== undefined && { url }), ...(headers !== undefined && { headers }), ...(enabled !== undefined && { enabled }), ...(environment !== undefined && { environment }), organizationId, groupIds, credential, _id: id, internal: true })

        if (existing.trust && ((url !== undefined && url !== existing.url) || !sameCredential(existing.credential, credential))) mcpServer.lockForNewEndpoint()

        const result = await this.mcpServerRepository.update(mcpServer, scope, { expectedVersion: existing.__v })

        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result
    }
}
