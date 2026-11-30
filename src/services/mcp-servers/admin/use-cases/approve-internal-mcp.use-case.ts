import { BaseUseCase } from 'nanosaas/common'
import { AdminParams } from '../admin-params'
import { Scope } from 'nanosaas/db'
import { McpServer, McpServerProps } from '../../entities'
import { McpServerRepository } from '../../repositories'
import { McpCredentialError, resolveMcpHeaders } from '../../credentials'

export interface Params extends AdminParams {
    id: string
}

export type Output = McpServerProps

export class ApproveInternalMcpUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly mcpServerRepository = new McpServerRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { id, actor } = params
        const scope = params.scope ?? Scope.asAdmin(actor)
        const existing = await this.mcpServerRepository.findInternalById(id, scope)

        if (!existing) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        const manifest = await this.read(existing, actor)
        const mcpServer = McpServer.fromJSON({ ...existing, _id: id, internal: true })

        mcpServer.addManifest(manifest)
        mcpServer.approve(manifest.hash)

        const result = await this.mcpServerRepository.update(mcpServer, scope, { expectedVersion: existing.__v })

        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result
    }

    private async read (existing: McpServerProps, actor: Params['actor']) {
        try {
            const headers = await resolveMcpHeaders(existing, actor as any)

            return await McpServer.fromJSON({ ...existing, headers }).fetchManifest()
        } catch (error: any) {
            if (error instanceof McpCredentialError) this.throwHttpError({ statusCode: 409, errorMessage: `The credential of the MCP server is not usable (${error.failure}): connect the integration first` })

            this.throwHttpError({ statusCode: 502, errorMessage: 'The MCP server could not be reached to read its tools' })
        }
    }
}
