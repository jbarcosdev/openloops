import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { ShareType } from 'nanosaas/common'
import { CredentialStatus, createIntegration, deleteIntegration, listIntegrations, updateIntegration } from 'nanosaas/integrations'
import { listManagedOrganizations } from 'nanosaas/organizations'
import { startAuthorization } from 'nanosaas/oauth'
import { listGroupsOfUser } from 'nanosaas/groups'
import { McpServer } from '@services/mcp-servers/entities'
import { CreateConnectorUseCase } from '@services/connectors/admin/use-cases/create-connector.use-case'
import { ConnectorAuth } from '@services/connectors/entities'
import { connectConnector, connectorVisibility, ConnectorStatus, ConnectorTestFailure, disconnectConnector, listConnectorsOfPerson, saveApplicationConnection, testConnector } from '@services/connectors/person'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)
jest.mock('@services/mcp-servers/entities', () => jest.requireActual('@services/mcp-servers/entities'))
jest.mock('@services/connectors/visible', () => jest.requireActual('@services/connectors/visible'))
jest.mock('nanosaas/organizations', () => ({ ...jest.requireActual('nanosaas/organizations'), listManagedOrganizations: jest.fn(async () => []) }))
jest.mock('nanosaas/groups', () => ({ listGroupsOfUser: jest.fn(async () => []) }))
jest.mock('nanosaas/oauth', () => ({ ...jest.requireActual('nanosaas/oauth'), startAuthorization: jest.fn(async () => ({ authorizationUrl: 'https://slack.test/authorize?state=s' })) }))
jest.mock('nanosaas/integrations', () => ({ ...jest.requireActual('nanosaas/integrations'), listIntegrations: jest.fn(), createIntegration: jest.fn(), updateIntegration: jest.fn(), deleteIntegration: jest.fn(), getIntegrationAccessToken: jest.fn() }))

const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }
const ana: any = { userId: new ObjectId().toHexString() }
const requestContext: any = { ip: '1.1.1.1' }
const oauth = { authorizationEndpoint: 'https://slack.test/authorize', tokenEndpoint: 'https://slack.test/token', clientId: 'client-1', clientSecret: 'secret-1' }

describe('the connectors of a person', () => {
    const create = async (body: any) => String((await new CreateConnectorUseCase().execute({ payload: body, actor: admin }))._id)
    const connections = (items: any[]) => jest.mocked(listIntegrations).mockResolvedValue({ items, hasMore: false } as any)

    beforeEach(() => {
        fakeMongo.reset()
        jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue({ hash: 'h', tools: [] } as any)
        jest.mocked(listManagedOrganizations).mockResolvedValue([])
        jest.mocked(listGroupsOfUser).mockResolvedValue([])
        connections([])
        jest.mocked(createIntegration).mockClear()
        jest.mocked(updateIntegration).mockClear()
        jest.mocked(deleteIntegration).mockClear()
        jest.mocked(startAuthorization).mockClear()
    })

    afterEach(() => jest.restoreAllMocks())

    it('asks for the groups of the person only inside an organization', async () => {
        const organizationId = new ObjectId().toHexString()
        const groupId = new ObjectId()
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }] as any)

        expect(await connectorVisibility(ana)).toEqual({ userId: ana.userId })
        expect(listGroupsOfUser).not.toHaveBeenCalled()
        expect(await connectorVisibility(ana, organizationId)).toEqual({ userId: ana.userId, organizationId, groupIds: [String(groupId)] })
    })

    it('lists what they see with the state of their connection', async () => {
        const open = await create({ name: 'crm', url: 'http://fake/crm' })
        const shared = await create({ name: 'ledger', url: 'http://fake/ledger', auth: ConnectorAuth.SHARED, headers: { Authorization: 'Bearer k' } })
        const slack = await create({ name: 'slack', url: 'http://fake/slack', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
        const key = await create({ name: 'zainar', url: 'http://fake/zainar', auth: ConnectorAuth.API_KEY, service: 'zainar' })
        const statuses = async () => Object.fromEntries((await listConnectorsOfPerson({ actor: ana })).map(item => [item.id, item.status]))

        expect(await statuses()).toEqual({ [open]: ConnectorStatus.READY, [shared]: ConnectorStatus.READY, [slack]: ConnectorStatus.NEEDS_CONNECTION, [key]: ConnectorStatus.NEEDS_CONNECTION })

        connections([{ _id: new ObjectId(), credentials: { status: CredentialStatus.VALID } }])
        expect((await statuses())[slack]).toBe(ConnectorStatus.CONNECTED)

        connections([{ _id: new ObjectId(), credentials: { status: CredentialStatus.REVOKED } }])
        expect((await statuses())[slack]).toBe(ConnectorStatus.NEEDS_RECONNECTION)
        expect(listIntegrations).toHaveBeenCalledWith({ actor: ana, service: 'slack', appId: slack })
    })

    it('does not show what is shared with somebody else', async () => {
        jest.mocked(listManagedOrganizations).mockResolvedValue([{ _id: 'o' }] as any)
        await create({ name: 'private', url: 'http://fake/private', sharedWith: [{ type: ShareType.USER, id: new ObjectId().toHexString() }] })
        const mine = await create({ name: 'mine', url: 'http://fake/mine', sharedWith: [{ type: ShareType.USER, id: ana.userId }] })

        expect((await listConnectorsOfPerson({ actor: ana })).map(item => item.id)).toEqual([mine])
    })

    it('starts the authorization with the client of the connector, and keeps the connection in the person', async () => {
        const slack = await create({ name: 'slack', url: 'http://fake/slack', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })

        expect(await connectConnector({ actor: ana, connectorId: slack, requestContext, returnPath: '/connectors' })).toEqual({ authorizationUrl: 'https://slack.test/authorize?state=s' })
        expect(startAuthorization).toHaveBeenCalledWith({ provider: 'slack', actor: ana, requestContext, payload: { purpose: 'integration', service: 'slack', appId: slack, returnPath: '/connectors' } })
    })

    it('saves the key of the person, and changes it when there is one', async () => {
        const key = await create({ name: 'zainar', url: 'http://fake/zainar', auth: ConnectorAuth.API_KEY, service: 'zainar' })

        expect(await connectConnector({ actor: ana, connectorId: key, requestContext, returnPath: '/connectors', apiKey: ' k-1 ' })).toEqual({ connected: true })
        expect(createIntegration).toHaveBeenCalledWith({ actor: ana, payload: { service: 'zainar', appId: key, handle: 'zainar', credentials: { type: 'api_key', status: 'valid', apiKey: 'k-1' } } })

        const existing = new ObjectId()
        connections([{ _id: existing }])
        await connectConnector({ actor: ana, connectorId: key, requestContext, returnPath: '/connectors', apiKey: 'k-2' })

        expect(updateIntegration).toHaveBeenCalledWith({ actor: ana, id: String(existing), payload: { credentials: { type: 'api_key', status: 'valid', apiKey: 'k-2' } } })
    })

    it('refuses a missing key, a connector that is not connected by the person and one that is not visible', async () => {
        const key = await create({ name: 'zainar', url: 'http://fake/zainar', auth: ConnectorAuth.API_KEY, service: 'zainar' })
        const open = await create({ name: 'crm', url: 'http://fake/crm' })
        const params = { actor: ana, requestContext, returnPath: '/connectors' }

        await expect(connectConnector({ ...params, connectorId: key })).rejects.toMatchObject({ statusCode: 400 })
        await expect(connectConnector({ ...params, connectorId: open, apiKey: 'k' })).rejects.toMatchObject({ statusCode: 400 })
        await expect(connectConnector({ ...params, connectorId: new ObjectId().toHexString() })).rejects.toMatchObject({ statusCode: 404 })
    })

    it('disconnects the connection of the person, and answers 404 when there is none', async () => {
        const key = await create({ name: 'zainar', url: 'http://fake/zainar', auth: ConnectorAuth.API_KEY, service: 'zainar' })

        await expect(disconnectConnector({ actor: ana, connectorId: key })).rejects.toMatchObject({ statusCode: 404 })

        const connection = new ObjectId()
        connections([{ _id: connection }])
        await disconnectConnector({ actor: ana, connectorId: key })

        expect(deleteIntegration).toHaveBeenCalledWith({ actor: ana, id: String(connection) })
    })

    describe('connections that the application gives', () => {
        const managed = { tokenEndpoint: 'https://flowdesk.test/token', clientId: 'airunr', clientSecret: 'secret-1' }
        const createManaged = () => create({ name: 'Flow Desk', url: 'http://fake/flowdesk', auth: ConnectorAuth.OAUTH, service: 'flowdesk', oauth: managed })

        it('says that the connector is managed, and does not let the person connect or disconnect it', async () => {
            const id = await createManaged()
            connections([{ _id: new ObjectId(), credentials: { status: CredentialStatus.VALID } }])

            expect(await listConnectorsOfPerson({ actor: ana })).toEqual([expect.objectContaining({ id, managed: true, status: ConnectorStatus.CONNECTED })])
            await expect(connectConnector({ actor: ana, connectorId: id, requestContext, returnPath: '/connectors' })).rejects.toMatchObject({ statusCode: 403 })
            await expect(disconnectConnector({ actor: ana, connectorId: id })).rejects.toMatchObject({ statusCode: 403 })
            expect(startAuthorization).not.toHaveBeenCalled()
            expect(deleteIntegration).not.toHaveBeenCalled()
        })

        it('saves the refresh token of the person by the name of the connector, and replaces it', async () => {
            const id = await createManaged()

            await saveApplicationConnection({ actor: ana, connector: 'flowdesk', refreshToken: ' r-1 ' })
            expect(createIntegration).toHaveBeenCalledWith({ actor: ana, payload: { service: 'flowdesk', appId: id, handle: 'Flow Desk', credentials: { type: 'oauth2', status: 'valid', refreshToken: 'r-1' } } })

            const existing = new ObjectId()
            connections([{ _id: existing }])
            await saveApplicationConnection({ actor: ana, connector: 'Flow Desk', refreshToken: 'r-2' })

            expect(updateIntegration).toHaveBeenCalledWith({ actor: ana, id: String(existing), payload: { credentials: { type: 'oauth2', status: 'valid', refreshToken: 'r-2' } } })
        })

        it('refuses a connector that the person authorizes, one that does not exist and an empty token', async () => {
            await create({ name: 'slack', url: 'http://fake/slack', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
            await createManaged()

            for (const connector of ['slack', 'nothing']) await expect(saveApplicationConnection({ actor: ana, connector, refreshToken: 'r' })).rejects.toMatchObject({ statusCode: 404 })
            await expect(saveApplicationConnection({ actor: ana, connector: 'flowdesk', refreshToken: ' ' })).rejects.toMatchObject({ statusCode: 400 })
            expect(createIntegration).not.toHaveBeenCalled()
        })

        it('takes the token while the connector is turned off', async () => {
            await create({ name: 'flowdesk', url: 'http://fake/flowdesk', auth: ConnectorAuth.OAUTH, service: 'flowdesk', oauth: managed, enabled: false })

            await saveApplicationConnection({ actor: ana, connector: 'flowdesk', refreshToken: 'r-1' })

            expect(createIntegration).toHaveBeenCalled()
        })

        it('can be left open in a tenant with organizations', async () => {
            jest.mocked(listManagedOrganizations).mockResolvedValue([{ _id: 'o' }] as any)

            await expect(createManaged()).resolves.toEqual(expect.any(String))
        })
    })

    describe('testing a connection', () => {
        const reachable = (tools: any[]) => {
            jest.spyOn(McpServer.prototype, 'connect').mockResolvedValue({} as any)
            jest.spyOn(McpServer.prototype, 'inspect').mockResolvedValue({ manifest: { hash: 'h', tools: [] }, tools } as any)
            jest.spyOn(McpServer.prototype, 'disconnect').mockResolvedValue(undefined)
        }

        it('lists the tools that the connection gives', async () => {
            const slack = await create({ name: 'slack', url: 'http://fake/slack', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'token-1' } as any)
            reachable([{ name: 'send_message', description: 'Sends a message' }, { name: 'search' }])

            expect(await testConnector({ actor: ana, connectorId: slack })).toEqual({ ok: true, tools: [{ name: 'send_message', description: 'Sends a message' }, { name: 'search' }] })
            expect(McpServer.prototype.disconnect).toHaveBeenCalled()
        })

        it('tests a connector that needs no credential of the person', async () => {
            const open = await create({ name: 'crm', url: 'http://fake/crm' })
            reachable([{ name: 'ping' }])

            expect(await testConnector({ actor: ana, connectorId: open })).toEqual({ ok: true, tools: [{ name: 'ping' }] })
        })

        it('says that the person has to connect or reconnect', async () => {
            const slack = await create({ name: 'slack', url: 'http://fake/slack', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })

            jest.mocked(getIntegrationAccessToken).mockRejectedValue({ statusCode: 404 })
            expect(await testConnector({ actor: ana, connectorId: slack })).toEqual({ ok: false, tools: [], failure: ConnectorTestFailure.NEEDS_CONNECTION })

            jest.mocked(getIntegrationAccessToken).mockRejectedValue({ statusCode: 409 })
            expect(await testConnector({ actor: ana, connectorId: slack })).toEqual({ ok: false, tools: [], failure: ConnectorTestFailure.REVOKED })
        })

        it('says that the server cannot be reached, without leaking the error', async () => {
            const open = await create({ name: 'crm', url: 'http://fake/crm' })
            jest.spyOn(McpServer.prototype, 'connect').mockRejectedValue(new Error('secret-token-in-the-url'))
            jest.spyOn(McpServer.prototype, 'disconnect').mockResolvedValue(undefined)

            const result = await testConnector({ actor: ana, connectorId: open })

            expect(result).toEqual({ ok: false, tools: [], failure: ConnectorTestFailure.UNREACHABLE })
            expect(JSON.stringify(result)).not.toContain('secret')
        })

        it('answers 404 for a connector that the person does not see', async () => {
            await expect(testConnector({ actor: ana, connectorId: new ObjectId().toHexString() })).rejects.toMatchObject({ statusCode: 404 })
        })
    })
})
