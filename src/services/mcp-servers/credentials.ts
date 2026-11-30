import { ActorLike } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { McpCredential } from './entities'

const AUTHORIZATION = 'Authorization'
const USER_ID_HEADER = 'X-User-Id'
const NOT_FOUND = 404
const REVOKED = 409

export type McpCredentialFailure = 'needs_connection' | 'revoked'

export class McpCredentialError extends Error {
    constructor (readonly failure: McpCredentialFailure) {
        super(`The credential of the MCP server is not usable: ${failure}`)
    }
}

const withoutHeader = (headers: Record<string, string>, name: string): Record<string, string> => Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== name.toLowerCase()))

const accessToken = async (credential: McpCredential, actor: ActorLike): Promise<string> => {
    try {
        if (credential.integrationId) return (await getIntegrationAccessToken({ id: credential.integrationId, scope: Scope.system('Connect an MCP server with the shared integration of its organization') })).accessToken

        return (await getIntegrationAccessToken({ actor, service: credential.service })).accessToken
    } catch (error: any) {
        if (error?.statusCode === NOT_FOUND) throw new McpCredentialError('needs_connection')
        if (error?.statusCode === REVOKED) throw new McpCredentialError('revoked')

        throw error
    }
}

export async function resolveMcpHeaders (record: { headers?: Record<string, string>, credential?: McpCredential }, actor: ActorLike): Promise<Record<string, string>> {
    const headers = { ...record.headers }
    if (!record.credential?.integrationId && !record.credential?.service) return headers

    const token = await accessToken(record.credential, actor)
    const withToken = { ...withoutHeader(headers, AUTHORIZATION), [AUTHORIZATION]: `Bearer ${token}` }

    return record.credential.integrationId ? { ...withoutHeader(withToken, USER_ID_HEADER), [USER_ID_HEADER]: String(actor.userId) } : withToken
}
