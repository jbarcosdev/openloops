import { ActorLike } from 'nanosaas/common'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { ConnectorAuth } from './entities'

const AUTHORIZATION = 'Authorization'
const USER_ID_HEADER = 'X-User-Id'
const NOT_FOUND = 404
const REVOKED = 409

export type ConnectorCredentialFailure = 'needs_connection' | 'revoked'

export class ConnectorCredentialError extends Error {
    constructor (readonly failure: ConnectorCredentialFailure) {
        super(`The credential of the connector is not usable: ${failure}`)
    }
}

export interface ConnectorCredential {
    id?: string
    headers?: Record<string, string>
    auth?: ConnectorAuth
    service?: string
}

const withoutHeader = (headers: Record<string, string>, name: string): Record<string, string> => Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== name.toLowerCase()))

const accessToken = async (connector: ConnectorCredential, actor: ActorLike): Promise<string> => {
    try {
        return (await getIntegrationAccessToken({ actor, service: connector.service, appId: connector.id })).accessToken
    } catch (error: any) {
        if (error?.statusCode === NOT_FOUND) throw new ConnectorCredentialError('needs_connection')
        if (error?.statusCode === REVOKED) throw new ConnectorCredentialError('revoked')

        throw error
    }
}

export async function resolveConnectorHeaders (connector: ConnectorCredential, actor: ActorLike): Promise<Record<string, string>> {
    const headers = { ...connector.headers }

    switch (connector.auth ?? ConnectorAuth.NONE) {
        case ConnectorAuth.SHARED:
            return { ...withoutHeader(headers, USER_ID_HEADER), [USER_ID_HEADER]: String(actor.userId) }
        case ConnectorAuth.API_KEY:
        case ConnectorAuth.OAUTH:
            return { ...withoutHeader(headers, AUTHORIZATION), [AUTHORIZATION]: `Bearer ${await accessToken(connector, actor)}` }
        default:
            return headers
    }
}
