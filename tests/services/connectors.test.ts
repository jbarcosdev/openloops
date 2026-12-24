import { setMongoDBClientProvider, ObjectId, Scope } from 'nanosaas/db'
import { McpServer } from '@services/mcp-servers/entities'
import { CreateConnectorUseCase } from '@services/connectors/admin/use-cases/create-connector.use-case'
import { UpdateConnectorUseCase } from '@services/connectors/admin/use-cases/update-connector.use-case'
import { GetConnectorByIdUseCase } from '@services/connectors/admin/use-cases/get-connector-by-id.use-case'
import { ListConnectorsUseCase } from '@services/connectors/admin/use-cases/list-connectors.use-case'
import { DeleteConnectorUseCase } from '@services/connectors/admin/use-cases/delete-connector.use-case'
import { ApproveConnectorUseCase } from '@services/connectors/admin/use-cases/approve-connector.use-case'
import { CONNECTOR_SECRET_MASK } from '@services/connectors/admin'
import { ConnectorAuth } from '@services/connectors/entities'
import { findVisibleConnector, listVisibleConnectors } from '@services/connectors/visible'
import { resolveConnectorHeaders } from '@services/connectors/credentials'
import { connectorProviders, connectorServices } from '@services/connectors/sources'
import { ConnectorRepository } from '@services/connectors/repositories'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { listManagedOrganizations } from 'nanosaas/organizations'
import { SharePermission, ShareType } from 'nanosaas/common'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)
jest.mock('@services/mcp-servers/entities', () => jest.requireActual('@services/mcp-servers/entities'))
jest.mock('@services/connectors/visible', () => jest.requireActual('@services/connectors/visible'))
jest.mock('nanosaas/organizations', () => ({ ...jest.requireActual('nanosaas/organizations'), listManagedOrganizations: jest.fn(async () => []) }))
jest.mock('nanosaas/integrations', () => ({ ...jest.requireActual('nanosaas/integrations'), getIntegrationAccessToken: jest.fn() }))

const collection = () => fakeMongo.collection('connectors')

const regular: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }

const payload: any = { name: 'crm', url: 'http://fake/crm', headers: { 'X-App': 'sofi' } }

const oauth = { authorizationEndpoint: 'https://slack.test/authorize', tokenEndpoint: 'https://slack.test/token', clientId: 'client-1', clientSecret: 'secret-1', scopes: ['chat:write'] }

describe('connectors of the back office', () => {
    const create = (body: any = payload, actor = admin) => new CreateConnectorUseCase().execute({ payload: body, actor })
    const update = (id: string, body: any, actor = admin) => new UpdateConnectorUseCase().execute({ id, payload: body, actor })
    const stored = () => collection().docs[0]

    beforeEach(() => {
        fakeMongo.reset()
        jest.mocked(listManagedOrganizations).mockResolvedValue([])
        jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue({ hash: 'h', tools: [] } as any)
    })

    afterEach(() => jest.restoreAllMocks())

    describe('who can use them', () => {
        it('refuses every use case to a user who is not an admin', async () => {
            const created = await create()
            const id = String(created._id)
            const calls = [
                () => create(payload, regular),
                () => update(id, { enabled: false }, regular),
                () => new GetConnectorByIdUseCase().execute({ id, actor: regular }),
                () => new ListConnectorsUseCase().execute({ actor: regular }),
                () => new DeleteConnectorUseCase().execute({ id, actor: regular }),
                () => new ApproveConnectorUseCase().execute({ id, actor: regular }),
            ]

            for (const call of calls) await expect(call()).rejects.toMatchObject({ statusCode: 403 })
            expect(collection().docs).toHaveLength(1)
        })

        it('refuses a request without a user', async () => {
            await expect(new CreateConnectorUseCase().execute({ payload })).rejects.toMatchObject({ statusCode: 401 })
        })
    })

    describe('managing them', () => {
        it('creates an enabled connector with no owner, trust or verification', async () => {
            const created = await create()

            expect(created).toMatchObject({ name: 'crm', url: 'http://fake/crm', type: 'http', auth: 'none', enabled: true })
            expect(stored().ownerId).toBeUndefined()
            expect(stored().trust).toBeUndefined()
            expect(McpServer.prototype.fetchManifest).not.toHaveBeenCalled()
        })

        it('saves the description, trims it, removes it when it comes empty and refuses a long one', async () => {
            const created = await create({ ...payload, description: '  Customers and deals  ' })
            const id = String(created._id)

            expect(created.description).toBe('Customers and deals')
            expect(stored().description).toBe('Customers and deals')
            expect(await update(id, { name: 'crm2', __v: stored().__v })).toMatchObject({ description: 'Customers and deals' })
            expect((await update(id, { description: '', __v: stored().__v })).description).toBeUndefined()
            await expect(update(id, { description: 'x'.repeat(301), __v: stored().__v })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('needs a name and a web address', async () => {
            await expect(create({ name: 'crm' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ url: 'http://x' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ name: 'crm', url: 'not a url' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ name: 'crm', url: 'ftp://x/y' })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('refuses a second connector with the same name', async () => {
            await create()

            await expect(create()).rejects.toMatchObject({ statusCode: 409 })
        })

        it('refuses a name that only differs in case, spaces or signs', async () => {
            const created = await create()

            await expect(create({ name: 'C R-M', url: 'http://fake/other' })).rejects.toMatchObject({ statusCode: 409 })
            await expect(update(String(created._id), { name: 'CRM' })).resolves.toMatchObject({ name: 'CRM' })
        })

        it('updates, disables, renames and detects a stale version', async () => {
            const created = await create()
            const id = String(created._id)

            expect(await update(id, { enabled: false, name: 'crm2', __v: stored().__v })).toMatchObject({ name: 'crm2', enabled: false })
            await expect(update(id, { enabled: true, __v: stored().__v - 1 })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 })
        })

        it('refuses to rename to a name that is taken and to blank the url', async () => {
            await create()
            const other = await create({ name: 'erp', url: 'http://fake/erp' })

            await expect(update(String(other._id), { name: 'crm' })).rejects.toMatchObject({ statusCode: 409 })
            await expect(update(String(other._id), { url: '' })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('lists and gets them, and deletes for good with a 404 for what does not exist', async () => {
            const created = await create()
            const id = String(created._id)

            expect((await new ListConnectorsUseCase().execute({ actor: admin })).items.map(item => item.name)).toEqual(['crm'])
            expect(await new GetConnectorByIdUseCase().execute({ id, actor: admin })).toMatchObject({ name: 'crm' })
            expect(await new GetConnectorByIdUseCase().execute({ id: String(new ObjectId()), actor: admin })).toBeNull()

            await new DeleteConnectorUseCase().execute({ id, actor: admin })
            expect(collection().docs).toHaveLength(0)
            await expect(new DeleteConnectorUseCase().execute({ id, actor: admin })).rejects.toMatchObject({ statusCode: 404 })
        })
    })

    describe('how people authenticate', () => {
        it('has no service or oauth when nobody connects, even if they are given', async () => {
            const created = await create({ ...payload, service: 'slack', oauth })

            expect(created.service).toBeUndefined()
            expect(created.oauth).toBeUndefined()
        })

        it('needs a service when each person connects, and a valid one', async () => {
            await expect(create({ ...payload, auth: ConnectorAuth.API_KEY })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'Slack Team' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'zainar' })).resolves.toMatchObject({ auth: 'api_key', service: 'zainar' })
        })

        it('needs the app of the provider for oauth', async () => {
            await expect(create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth: { ...oauth, clientSecret: undefined } })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth: { ...oauth, tokenEndpoint: 'nope' } })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth: { ...oauth, scopes: [''] } })).rejects.toMatchObject({ statusCode: 400 })
            expect(collection().docs).toHaveLength(0)
        })

        it('never gives back the client secret or the headers, and keeps them when they come back masked', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth, headers: { 'X-Key': 'k-1' } })

            expect(created.oauth).toMatchObject({ clientId: 'client-1', clientSecret: CONNECTOR_SECRET_MASK })
            expect(created.headers).toEqual({ 'X-Key': CONNECTOR_SECRET_MASK })
            expect(JSON.stringify(collection().docs)).not.toContain('secret-1')
            expect(JSON.stringify(collection().docs)).not.toContain('k-1')

            const shown = await new GetConnectorByIdUseCase().execute({ id: String(created._id), actor: admin })
            await update(String(created._id), { name: 'slack', oauth: shown!.oauth, headers: shown!.headers })

            const [connector] = await listVisibleConnectors({})
            expect(await new ConnectorRepositoryProbe().secretOf(connector.id)).toBe('secret-1')
            expect(connector.headers).toEqual({ 'X-Key': 'k-1' })
        })

        it('changes the secret when a new one is sent, and the headers when new ones are sent', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth, headers: { 'X-Key': 'k-1' } })
            const id = String(created._id)

            await update(id, { oauth: { clientSecret: 'secret-2' }, headers: { 'X-Key': 'k-2' } })

            expect(await new ConnectorRepositoryProbe().secretOf(id)).toBe('secret-2')
            expect((await listVisibleConnectors({}))[0].headers).toEqual({ 'X-Key': 'k-2' })

            await update(id, { headers: {} })
            expect((await listVisibleConnectors({}))[0].headers).toBeUndefined()
        })
    })

    describe('who they are shared with', () => {
        const organizationId = new ObjectId().toHexString()
        const otherOrganizationId = new ObjectId().toHexString()
        const ana = new ObjectId().toHexString()
        const groups = { marketing: new ObjectId().toHexString(), finance: new ObjectId().toHexString(), sales: new ObjectId().toHexString() }
        const org = (id: string) => ({ type: ShareType.ORGANIZATION, id })
        const group = (id: string) => ({ type: ShareType.GROUP, id })
        const person = (id: string) => ({ type: ShareType.USER, id })

        const withOrganizations = (count: number) => (listManagedOrganizations as jest.Mock).mockResolvedValue(Array.from({ length: count }, () => ({ _id: new ObjectId().toHexString() })))

        const seed = async () => {
            await create({ name: 'everyone', url: 'http://fake/everyone' })
            withOrganizations(2)
            await create({ name: 'org-wide', url: 'http://fake/org-wide', sharedWith: [org(organizationId)] })
            await create({ name: 'marketing-only', url: 'http://fake/marketing', sharedWith: [group(groups.marketing)] })
            await create({ name: 'finance-or-sales', url: 'http://fake/finance', sharedWith: [group(groups.finance), group(groups.sales)] })
            await create({ name: 'other-org', url: 'http://fake/other', sharedWith: [org(otherOrganizationId)] })
            await create({ name: 'only-ana', url: 'http://fake/ana', sharedWith: [person(ana)] })
            await create({ name: 'off', url: 'http://fake/off', sharedWith: [org(organizationId)], enabled: false })
        }

        const names = async (visibility: { userId?: string, organizationId?: string, groupIds?: string[] }) => (await listVisibleConnectors(visibility)).map(item => item.name).sort()

        beforeEach(() => withOrganizations(0))

        it('stores who it is shared with, once and for reading only', async () => {
            withOrganizations(1)
            const created = await create({ ...payload, sharedWith: [org(organizationId), org(organizationId), group(groups.marketing)] })

            expect(created.sharedWith).toEqual([
                { type: ShareType.ORGANIZATION, id: new ObjectId(organizationId), permission: SharePermission.READ },
                { type: ShareType.GROUP, id: new ObjectId(groups.marketing), permission: SharePermission.READ },
            ])
            expect(stored().sharedWith).toHaveLength(2)
        })

        it('refuses an unknown type, a bad id and something that is not a list', async () => {
            await expect(create({ ...payload, sharedWith: [{ type: 'team', id: organizationId }] })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, sharedWith: [org('nope')] })).rejects.toMatchObject({ statusCode: 400 })
            await expect(create({ ...payload, sharedWith: org(organizationId) })).rejects.toMatchObject({ statusCode: 400 })
            expect(collection().docs).toHaveLength(0)
        })

        it('leaves a connector open to everybody only when the tenant has no organizations', async () => {
            await expect(create(payload)).resolves.toMatchObject({ name: 'crm' })

            withOrganizations(1)

            await expect(create({ ...payload, name: 'second' })).rejects.toMatchObject({ statusCode: 400 })
            await expect(update(String(stored()._id), { enabled: false })).rejects.toMatchObject({ statusCode: 400 })
            await expect(update(String(stored()._id), { sharedWith: [org(organizationId)] })).resolves.toMatchObject({ name: 'crm' })
            await expect(update(String(stored()._id), { enabled: false })).resolves.toMatchObject({ enabled: false })
            await expect(update(String(stored()._id), { sharedWith: [] })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('shows everybody the open ones, and each recipient only what is shared with them', async () => {
            await seed()

            expect(await names({})).toEqual(['everyone'])
            expect(await names({ userId: ana })).toEqual(['everyone', 'only-ana'])
            expect(await names({ userId: ana, organizationId: otherOrganizationId })).toEqual(['everyone', 'only-ana', 'other-org'])
            expect(await names({ organizationId })).toEqual(['everyone', 'org-wide'])
        })

        it('shows a connector shared with groups only to the people of one of them', async () => {
            await seed()

            expect(await names({ organizationId, groupIds: [groups.marketing] })).toEqual(['everyone', 'marketing-only', 'org-wide'])
            expect(await names({ organizationId, groupIds: [groups.sales] })).toEqual(['everyone', 'finance-or-sales', 'org-wide'])
            expect(await names({ organizationId, groupIds: [new ObjectId().toHexString()] })).toEqual(['everyone', 'org-wide'])
        })

        it('hides a connector shared with an organization that does not exist anymore, instead of opening it', async () => {
            withOrganizations(1)
            await create({ ...payload, sharedWith: [org(new ObjectId().toHexString())] })

            expect(await names({ userId: ana, organizationId })).toEqual([])
        })

        it('checks one connector again for the person, so a disabled one is gone', async () => {
            await seed()
            const visibility = { organizationId, groupIds: [groups.marketing] }
            const marketing = (await listVisibleConnectors(visibility)).find(item => item.name === 'marketing-only')!

            expect(await findVisibleConnector(marketing.id, visibility)).toMatchObject({ name: 'marketing-only' })
            expect(await findVisibleConnector(marketing.id, { organizationId, groupIds: [groups.sales] })).toBeNull()

            await update(marketing.id, { enabled: false })

            expect(await findVisibleConnector(marketing.id, visibility)).toBeNull()
        })

        it('changes who it is shared with, and clears it when nobody has organizations', async () => {
            withOrganizations(1)
            const created = await create({ ...payload, sharedWith: [org(organizationId)] })
            const id = String(created._id)

            await update(id, { sharedWith: [group(groups.sales), person(ana)] })
            expect(stored().sharedWith.map((item: any) => item.type)).toEqual([ShareType.GROUP, ShareType.USER])

            withOrganizations(0)
            await update(id, { sharedWith: [] })
            expect(stored().sharedWith).toBeUndefined()
        })

        it('lists the connectors that are shared with one organization', async () => {
            await seed()

            const page = await new ListConnectorsUseCase().execute({ actor: admin, organizationId, options: { limit: 20 } })

            expect(page.items.map(item => item.name).sort()).toEqual(['off', 'org-wide'])
        })
    })

    describe('approving one', () => {
        const live = { hash: 'manifest-1', tools: [] } as any
        const approve = (id: string, actor = admin) => new ApproveConnectorUseCase().execute({ id, actor })

        beforeEach(() => jest.mocked(getIntegrationAccessToken).mockReset())

        it('refreshes and does not pin an OAuth connector without authorization endpoint', async () => {
            const { authorizationEndpoint, ...managed } = oauth
            const created = await create({ name: 'flowdesk', url: 'http://fake/flowdesk', auth: ConnectorAuth.OAUTH, service: 'flowdesk', oauth: managed })
            const id = String(created._id)

            expect(created.oauth).not.toHaveProperty('authorizationEndpoint')
            await expect(approve(id)).rejects.toMatchObject({ statusCode: 400 })
            await expect(connectorProviders().find('flowdesk', id)).resolves.toBeDefined()
        })

        it('pins the manifest it reads and returns the connector approved', async () => {
            const created = await create()
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)

            expect(await approve(String(created._id))).toMatchObject({ trust: 'approved', approvedHash: 'manifest-1' })
            expect(stored().history[0].hash).toBe('manifest-1')
        })

        it('reads the manifest with the connection of the admin and stores no token', async () => {
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'token-9' })
            const created = await create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'zainar' })
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)

            await approve(String(created._id))

            expect(getIntegrationAccessToken).toHaveBeenCalledWith({ actor: admin, service: 'zainar', appId: String(created._id) })
            expect(JSON.stringify(collection().docs)).not.toContain('token-9')
        })

        it('answers 409 when the admin has not connected and 502 when the server is down', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'zainar' })
            jest.mocked(getIntegrationAccessToken).mockRejectedValue({ statusCode: 404 })

            await expect(approve(String(created._id))).rejects.toMatchObject({ statusCode: 409 })

            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 't' })
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockRejectedValue(new Error('down'))

            await expect(approve(String(created._id))).rejects.toMatchObject({ statusCode: 502 })
        })

        it('locks an approved connector again when its address or its authentication change, and not when it is renamed', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'zainar' })
            const id = String(created._id)
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 't' })
            await approve(id)

            await update(id, { name: 'renamed', headers: { 'X-App': 'other' } })
            expect(stored()).toMatchObject({ trust: 'approved', approvedHash: 'manifest-1' })

            await update(id, { service: 'zainar2' })
            expect(stored()).toMatchObject({ trust: 'locked' })
            expect(stored().approvedHash).toBeNull()

            await approve(id)
            await update(id, { url: 'http://fake/new' })
            expect(stored()).toMatchObject({ trust: 'locked' })
        })
    })

    describe('the headers of a connection', () => {
        const actor: any = { userId: 'user-1' }

        beforeEach(() => jest.mocked(getIntegrationAccessToken).mockReset())

        it('are the ones of the record when nobody authenticates', async () => {
            expect(await resolveConnectorHeaders({ auth: ConnectorAuth.NONE, headers: { 'X-App': 'sofi' } }, actor)).toEqual({ 'X-App': 'sofi' })
            expect(await resolveConnectorHeaders({ headers: { 'X-App': 'sofi' } }, actor)).toEqual({ 'X-App': 'sofi' })
            expect(getIntegrationAccessToken).not.toHaveBeenCalled()
        })

        it('say who asks when the key is shared, never what the caller wrote', async () => {
            expect(await resolveConnectorHeaders({ auth: ConnectorAuth.SHARED, headers: { Authorization: 'Bearer shared', 'x-user-id': 'spoofed' } }, actor)).toEqual({ Authorization: 'Bearer shared', 'X-User-Id': 'user-1' })
            expect(getIntegrationAccessToken).not.toHaveBeenCalled()
        })

        it('carry the token of the connection of the person to that app, replacing any authorization header', async () => {
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'mine' })

            const headers = await resolveConnectorHeaders({ id: 'app-1', auth: ConnectorAuth.OAUTH, service: 'slack', headers: { authorization: 'Bearer old', 'X-App': 'sofi' } }, actor)

            expect(headers).toEqual({ 'X-App': 'sofi', Authorization: 'Bearer mine' })
            expect(getIntegrationAccessToken).toHaveBeenCalledWith({ actor, service: 'slack', appId: 'app-1' })
        })

        it('tell a person who did not connect from one whose connection was revoked', async () => {
            const connector = { id: 'app-1', auth: ConnectorAuth.API_KEY, service: 'zainar' }

            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce({ statusCode: 404 })
            await expect(resolveConnectorHeaders(connector, actor)).rejects.toMatchObject({ failure: 'needs_connection' })

            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce({ statusCode: 409 })
            await expect(resolveConnectorHeaders(connector, actor)).rejects.toMatchObject({ failure: 'revoked' })

            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce(new Error('timeout'))
            await expect(resolveConnectorHeaders(connector, actor)).rejects.toThrow('timeout')
        })
    })

    describe('loading them for a run', () => {
        it('returns only the enabled connectors, with what is needed to connect', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.SHARED })
            await create({ name: 'off', url: 'http://fake/off', enabled: false })

            expect(await listVisibleConnectors({})).toEqual([{ id: String(created._id), name: 'crm', url: 'http://fake/crm', headers: { 'X-App': 'sofi' }, auth: 'shared' }])
        })
    })

    describe('the services and the providers they give to the integrations', () => {
        it('are the services that people connect to, one for each service name', async () => {
            await create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
            await create({ name: 'slack-2', url: 'http://fake/slack-2', auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
            await create({ name: 'zainar', url: 'http://fake/zainar', auth: ConnectorAuth.API_KEY, service: 'zainar' })
            await create({ name: 'open', url: 'http://fake/open', auth: ConnectorAuth.SHARED })

            const source = connectorServices()

            expect(await source.find('slack')).toEqual({ service: 'slack', kind: 'connector', provider: 'slack' })
            expect(await source.find('open')).toBeUndefined()
            expect((await source.list()).map(item => item.service).sort()).toEqual(['slack', 'zainar'])
        })

        it('build the provider of the app of a connector with its client, and only for that app', async () => {
            const first = await create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth })
            const second = await create({ name: 'slack-2', url: 'http://fake/slack-2', auth: ConnectorAuth.OAUTH, service: 'slack', oauth: { ...oauth, clientId: 'client-2' } })
            const source = connectorProviders()

            const url = (provider: any) => new URL(provider.authorizationUrl({ service: 'slack', state: 's', redirectUri: 'https://api/cb', codeChallenge: 'c' }))

            expect(url(await source.find('slack', String(first._id))).searchParams.get('client_id')).toBe('client-1')
            expect(url(await source.find('slack', String(second._id))).searchParams.get('client_id')).toBe('client-2')
            expect(await source.find('slack')).toBeUndefined()
            expect(await source.find('other', String(first._id))).toBeUndefined()
            expect(await source.find('slack', String(new ObjectId()))).toBeUndefined()
        })

        it('build the provider with the scope parameter and the token path of the app', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.OAUTH, service: 'slack', oauth: { ...oauth, scopeParameter: 'user_scope', codeTokenPath: 'authed_user', claims: { accountId: 'user_id', handle: 'user' } } })
            const provider: any = await connectorProviders().find('slack', String(created._id))
            const query = new URL(provider.authorizationUrl({ service: 'slack', state: 's', redirectUri: 'https://api/cb', codeChallenge: 'c' })).searchParams

            expect(query.has('user_scope')).toBe(true)
            expect(query.has('scope')).toBe(false)
            expect(provider.tokensOfCode({ authed_user: { access_token: 'token-1' } })).toEqual({ access_token: 'token-1' })
            expect(provider.profileOf({ user_id: 'U1', user: 'jose' })).toMatchObject({ accountId: 'U1', handle: 'jose' })
        })

        it('give no provider to a connector that does not use oauth', async () => {
            const created = await create({ ...payload, auth: ConnectorAuth.API_KEY, service: 'zainar' })

            expect(await connectorProviders().find('zainar', String(created._id))).toBeUndefined()
        })
    })

    describe('with the session of the user', () => {
        const session = { name: 'flowdesk', url: 'http://fake/flowdesk', auth: ConnectorAuth.USER_SESSION }

        it('needs no service and can be left open when the tenant has organizations', async () => {
            jest.mocked(listManagedOrganizations).mockResolvedValue([{} as any])

            await expect(create(session)).resolves.toMatchObject({ auth: ConnectorAuth.USER_SESSION })
            jest.mocked(listManagedOrganizations).mockResolvedValue([])
        })

        it('is not approved and is never read as pinned', async () => {
            const created = await create(session)
            collection().docs[0].trust = 'locked'

            await expect(new ApproveConnectorUseCase().execute({ id: String(created._id), actor: admin })).rejects.toMatchObject({ statusCode: 400 })
            expect((await findVisibleConnector(String(created._id), { userId: regular.userId }))?.trust).toBeUndefined()
        })

        it('sends the token of the session and fails without it', async () => {
            await expect(resolveConnectorHeaders({ auth: ConnectorAuth.USER_SESSION, headers: { authorization: 'Bearer old' } }, regular, 'token-1')).resolves.toEqual({ Authorization: 'Bearer token-1' })
            await expect(resolveConnectorHeaders({ auth: ConnectorAuth.USER_SESSION }, regular)).rejects.toMatchObject({ failure: 'needs_session' })
        })
    })
})

class ConnectorRepositoryProbe {
    async secretOf (id: string): Promise<string | undefined> {
        return (await new ConnectorRepository().findById(id, Scope.system('test')))?.oauth?.clientSecret
    }
}
