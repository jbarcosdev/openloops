import { ActorLike, ErrorMessage, HttpError, HttpStatus, RequestContext } from 'nanosaas/common'
import { listGroupsOfUser } from 'nanosaas/groups'
import { CredentialStatus, CredentialType, createIntegration, deleteIntegration, listIntegrations, updateIntegration } from 'nanosaas/integrations'
import { OAuthPurpose, startAuthorization } from 'nanosaas/oauth'
import { Scope } from 'nanosaas/db'
import { McpServer } from '@services/mcp-servers/entities'
import { ConnectorCredentialError, ConnectorCredentialFailure, resolveConnectorHeaders } from './credentials'
import { ConnectorAuth, isManagedByApplication } from './entities'
import { ConnectorRepository, ConnectorVisibility } from './repositories'
import { findVisibleConnector, listVisibleConnectors, StoredConnector } from './visible'

export enum ConnectorStatus {
    READY = 'ready',
    CONNECTED = 'connected',
    NEEDS_CONNECTION = 'needs_connection',
    NEEDS_RECONNECTION = 'needs_reconnection',
}

export enum ConnectorTestFailure {
    NEEDS_CONNECTION = 'needs_connection',
    NEEDS_SESSION = 'needs_session',
    REVOKED = 'revoked',
    UNREACHABLE = 'unreachable',
}

export interface ConnectorTest {
    ok: boolean
    tools: { name: string, description?: string }[]
    failure?: ConnectorTestFailure
}

export interface PersonConnector {
    id: string
    name: string
    auth: ConnectorAuth
    service?: string
    status: ConnectorStatus
    managed?: true
}

export interface PersonParams {
    actor: ActorLike
    organizationId?: string
}

export interface ConnectParams extends PersonParams {
    connectorId: string
    requestContext: RequestContext
    returnPath: string
    apiKey?: string
}

export async function connectorVisibility (actor: ActorLike, organizationId?: string): Promise<ConnectorVisibility> {
    if (!organizationId) return { userId: actor.userId }

    const groups = await listGroupsOfUser({ actor, organizationId })

    return { userId: actor.userId, organizationId, groupIds: groups.map(group => String(group._id)) }
}

const connectionOf = async (connector: { id: string, service?: string }, actor: ActorLike) => (await listIntegrations({ actor, service: connector.service, appId: connector.id })).items[0]

const statusOf = async (connector: StoredConnector, actor: ActorLike): Promise<ConnectorStatus> => {
    if (connector.auth !== ConnectorAuth.API_KEY && connector.auth !== ConnectorAuth.OAUTH) return ConnectorStatus.READY

    const connection = await connectionOf(connector, actor)

    if (!connection) return ConnectorStatus.NEEDS_CONNECTION

    return connection.credentials?.status === CredentialStatus.VALID ? ConnectorStatus.CONNECTED : ConnectorStatus.NEEDS_RECONNECTION
}

const visibleOrFail = async ({ actor, organizationId }: PersonParams, connectorId: string): Promise<StoredConnector> => {
    const connector = await findVisibleConnector(connectorId, await connectorVisibility(actor, organizationId))

    if (!connector) throw new HttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

    return connector
}

const connectableOrFail = async (params: PersonParams, connectorId: string): Promise<StoredConnector> => {
    const connector = await visibleOrFail(params, connectorId)

    if (connector.managed) throw new HttpError({ statusCode: HttpStatus.FORBIDDEN, errorMessage: ErrorMessage.FORBIDDEN })

    return connector
}

export async function listConnectorsOfPerson (params: PersonParams): Promise<PersonConnector[]> {
    const connectors = await listVisibleConnectors(await connectorVisibility(params.actor, params.organizationId))

    return Promise.all(connectors.map(async connector => ({
        id: connector.id,
        name: connector.name,
        auth: connector.auth,
        ...(connector.service ? { service: connector.service } : {}),
        status: await statusOf(connector, params.actor),
        ...(connector.managed ? { managed: connector.managed } : {}),
    })))
}

export async function connectConnector (params: ConnectParams): Promise<{ authorizationUrl: string } | { connected: true }> {
    const { actor, requestContext, returnPath, apiKey } = params
    const connector = await connectableOrFail(params, params.connectorId)

    if (connector.auth === ConnectorAuth.OAUTH) {
        return startAuthorization({ provider: connector.service!, actor, requestContext, payload: { purpose: OAuthPurpose.INTEGRATION, service: connector.service!, appId: connector.id, returnPath } }) as Promise<{ authorizationUrl: string }>
    }

    if (connector.auth !== ConnectorAuth.API_KEY || !apiKey?.trim()) throw new HttpError({ statusCode: HttpStatus.BAD_REQUEST, errorMessage: ErrorMessage.MISSING_FIELDS })

    const credentials = { type: CredentialType.API_KEY, status: CredentialStatus.VALID, apiKey: apiKey.trim() }
    const existing = await connectionOf(connector, actor)

    if (existing) await updateIntegration({ actor, id: String(existing._id), payload: { credentials } })
    else await createIntegration({ actor, payload: { service: connector.service, appId: connector.id, handle: connector.name, credentials } })

    return { connected: true }
}

export async function disconnectConnector (params: PersonParams & { connectorId: string }): Promise<void> {
    const connector = await connectableOrFail(params, params.connectorId)
    const connection = await connectionOf(connector, params.actor)

    if (!connection) throw new HttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })

    await deleteIntegration({ actor: params.actor, id: String(connection._id) })
}

export interface ApplicationConnectionParams {
    actor: ActorLike
    connector: string
    refreshToken: string
}

// The application is the authority on who the person is, so it gives the token that nobody is asked to authorize
export async function saveApplicationConnection ({ actor, connector, refreshToken }: ApplicationConnectionParams): Promise<void> {
    const repository = new ConnectorRepository()
    const scope = Scope.system('Find the connector that the application gives a connection for')
    const named = await repository.findByName(connector, scope)
    const found = named ? await repository.findById(String(named._id), scope) : null

    // A connector that is turned off still takes the token: turning it off must not break the sign in of the application
    if (!found || !isManagedByApplication(found)) throw new HttpError({ statusCode: HttpStatus.NOT_FOUND, errorMessage: ErrorMessage.RESOURCE_NOT_FOUND })
    if (!refreshToken?.trim()) throw new HttpError({ statusCode: HttpStatus.BAD_REQUEST, errorMessage: ErrorMessage.MISSING_FIELDS })

    const id = String(found._id)
    const credentials = { type: CredentialType.OAUTH2, status: CredentialStatus.VALID, refreshToken: refreshToken.trim() }
    const existing = await connectionOf({ id, service: found.service }, actor)

    if (existing) await updateIntegration({ actor, id: String(existing._id), payload: { credentials } })
    else await createIntegration({ actor, payload: { service: found.service, appId: id, handle: found.name, credentials } })
}

const TEST_FAILURES: Record<ConnectorCredentialFailure, ConnectorTestFailure> = {
    [ConnectorCredentialFailure.NEEDS_CONNECTION]: ConnectorTestFailure.NEEDS_CONNECTION,
    [ConnectorCredentialFailure.NEEDS_SESSION]: ConnectorTestFailure.NEEDS_SESSION,
    [ConnectorCredentialFailure.REVOKED]: ConnectorTestFailure.REVOKED,
}

export async function testConnector (params: PersonParams & { connectorId: string, sessionToken?: string }): Promise<ConnectorTest> {
    const connector = await visibleOrFail(params, params.connectorId)
    let headers: Record<string, string>

    try {
        headers = await resolveConnectorHeaders(connector, params.actor, params.sessionToken)
    } catch (error) {
        if (!(error instanceof ConnectorCredentialError)) throw error

        return { ok: false, tools: [], failure: TEST_FAILURES[error.failure] }
    }

    const server = McpServer.fromJSON({ name: connector.name, url: connector.url, type: 'http', headers })

    try {
        const { tools } = await server.inspect(await server.connect())

        return { ok: true, tools: tools.map(tool => ({ name: tool.name, ...(tool.description ? { description: tool.description } : {}) })) }
    } catch {
        return { ok: false, tools: [], failure: ConnectorTestFailure.UNREACHABLE }
    } finally {
        await server.disconnect().catch(() => undefined)
    }
}
