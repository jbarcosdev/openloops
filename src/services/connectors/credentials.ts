import { ActorLike } from 'nanosaas/common'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { ConnectorAuth } from './entities'

const AUTHORIZATION = 'Authorization'
const USER_ID_HEADER = 'X-User-Id'
const NOT_FOUND = 404
const REVOKED = 409

export enum ConnectorCredentialFailure {
    NEEDS_CONNECTION = 'needs_connection',
    NEEDS_SESSION = 'needs_session',
    REVOKED = 'revoked',
}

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
        if (error?.statusCode === NOT_FOUND) throw new ConnectorCredentialError(ConnectorCredentialFailure.NEEDS_CONNECTION)
        if (error?.statusCode === REVOKED) throw new ConnectorCredentialError(ConnectorCredentialFailure.REVOKED)

        throw error
    }
}

const bearer = (headers: Record<string, string>, token: string): Record<string, string> => ({ ...withoutHeader(headers, AUTHORIZATION), [AUTHORIZATION]: `Bearer ${token}` })

export async function resolveConnectorHeaders (connector: ConnectorCredential, actor: ActorLike, sessionToken?: string): Promise<Record<string, string>> {
    const headers = { ...connector.headers }

    switch (connector.auth ?? ConnectorAuth.NONE) {
        case ConnectorAuth.SHARED:
            return { ...withoutHeader(headers, USER_ID_HEADER), [USER_ID_HEADER]: String(actor.userId) }
        case ConnectorAuth.API_KEY:
        case ConnectorAuth.OAUTH:
            return bearer(headers, await accessToken(connector, actor))
        case ConnectorAuth.USER_SESSION:
            if (!sessionToken) throw new ConnectorCredentialError(ConnectorCredentialFailure.NEEDS_SESSION)

            return bearer(headers, sessionToken)
        default:
            return headers
    }
}
