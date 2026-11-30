import { setMongoDBClientProvider, ObjectId } from 'nanosaas/db'
import { McpServer } from '@services/mcp-servers/entities'
import { CreateMcpServerUseCase } from '@services/mcp-servers/use-cases/create-mcpserver.use-case'
import { UpdateMcpServerUseCase } from '@services/mcp-servers/use-cases/update-mcpserver.use-case'
import { GetMcpServerByIdUseCase } from '@services/mcp-servers/use-cases/get-mcpserver-by-id.use-case'
import { DeleteMcpServerUseCase } from '@services/mcp-servers/use-cases/delete-mcpserver.use-case'
import { DecideMcpServerTrustUseCase } from '@services/mcp-servers/use-cases/decide-mcpserver-trust.use-case'
import { ListAllMcpServersByUserUseCase } from '@services/mcp-servers/use-cases/list-all-mcpservers-by-user.use-case'
import { ListMcpServersByUserUseCase } from '@services/mcp-servers/use-cases/list-mcpservers-by-user.use-case'
import { CreateInternalMcpUseCase } from '@services/mcp-servers/admin/use-cases/create-internal-mcp.use-case'
import { UpdateInternalMcpUseCase } from '@services/mcp-servers/admin/use-cases/update-internal-mcp.use-case'
import { GetInternalMcpByIdUseCase } from '@services/mcp-servers/admin/use-cases/get-internal-mcp-by-id.use-case'
import { ListInternalMcpsUseCase } from '@services/mcp-servers/admin/use-cases/list-internal-mcps.use-case'
import { DeleteInternalMcpUseCase } from '@services/mcp-servers/admin/use-cases/delete-internal-mcp.use-case'
import { ApproveInternalMcpUseCase } from '@services/mcp-servers/admin/use-cases/approve-internal-mcp.use-case'
import { findVisibleInternalMcp, listVisibleInternalMcps } from '@services/mcp-servers/internal'
import { resolveMcpHeaders } from '@services/mcp-servers/credentials'
import { getIntegrationAccessToken } from 'nanosaas/integrations'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)
jest.mock('@services/mcp-servers/entities', () => jest.requireActual('@services/mcp-servers/entities'))
jest.mock('@services/mcp-servers/internal', () => jest.requireActual('@services/mcp-servers/internal'))
jest.mock('nanosaas/integrations', () => ({ getIntegrationAccessToken: jest.fn() }))

const collection = () => fakeMongo.collection('mcp_servers')

const regular: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }

const payload: any = { name: 'crm', url: 'http://fake/crm', headers: { Authorization: 'Bearer {{token}}' } }

describe('internal MCP servers of the back office', () => {
    const createInternal = (body = payload, actor = admin) => new CreateInternalMcpUseCase().execute({ payload: body, actor })
    const stored = () => collection().docs[0]

    beforeEach(() => {
        fakeMongo.reset()
        jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue({ hash: 'h', tools: [] } as any)
    })

    afterEach(() => jest.restoreAllMocks())

    describe('who can use them', () => {
        it('refuses every use case to a user who is not an admin', async () => {
            const created = await createInternal()
            const id = String(created._id)
            const calls = [
                () => createInternal(payload, regular),
                () => new UpdateInternalMcpUseCase().execute({ id, payload: { enabled: false }, actor: regular }),
                () => new GetInternalMcpByIdUseCase().execute({ id, actor: regular }),
                () => new ListInternalMcpsUseCase().execute({ actor: regular }),
                () => new DeleteInternalMcpUseCase().execute({ id, actor: regular }),
            ]

            for (const call of calls) await expect(call()).rejects.toMatchObject({ statusCode: 403 })
            expect(collection().docs).toHaveLength(1)
        })

        it('refuses a request without a user', async () => {
            await expect(new CreateInternalMcpUseCase().execute({ payload })).rejects.toMatchObject({ statusCode: 401 })
        })
    })

    describe('managing them', () => {
        it('creates an enabled internal server without owner, trust or verification', async () => {
            const created = await createInternal()

            expect(created).toMatchObject({ name: 'crm', url: 'http://fake/crm', type: 'http', internal: true, enabled: true })
            expect(stored().ownerId).toBeUndefined()
            expect(stored().trust).toBeUndefined()
            expect(stored().history).toBeUndefined()
            expect(McpServer.prototype.fetchManifest).not.toHaveBeenCalled()
        })

        it('stores the environment and lets it change', async () => {
            const created = await createInternal({ ...payload, environment: 'staging' })
            expect(created.environment).toBe('staging')

            const updated = await new UpdateInternalMcpUseCase().execute({ id: String(created._id), payload: { environment: 'production', __v: stored().__v }, actor: admin })
            expect(updated.environment).toBe('production')
            expect(stored().environment).toBe('production')
        })

        it('needs a name and a url', async () => {
            await expect(createInternal({ name: 'crm' } as any)).rejects.toMatchObject({ statusCode: 400 })
            await expect(createInternal({ url: 'http://x' } as any)).rejects.toMatchObject({ statusCode: 400 })
        })

        it('refuses a second internal server with the same name', async () => {
            await createInternal()

            await expect(createInternal()).rejects.toMatchObject({ statusCode: 409 })
        })

        it('updates, disables, renames and detects a stale version', async () => {
            const created = await createInternal()
            const id = String(created._id)

            const updated = await new UpdateInternalMcpUseCase().execute({ id, payload: { enabled: false, name: 'crm2', __v: stored().__v }, actor: admin })
            expect(updated).toMatchObject({ name: 'crm2', enabled: false, internal: true })

            await expect(new UpdateInternalMcpUseCase().execute({ id, payload: { enabled: true, __v: stored().__v - 1 }, actor: admin }))
                .rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 })
        })

        it('refuses to rename to a name that is taken and to blank the url', async () => {
            await createInternal()
            const other = await createInternal({ name: 'erp', url: 'http://fake/erp' } as any)
            const id = String(other._id)

            await expect(new UpdateInternalMcpUseCase().execute({ id, payload: { name: 'crm' }, actor: admin })).rejects.toMatchObject({ statusCode: 409 })
            await expect(new UpdateInternalMcpUseCase().execute({ id, payload: { url: '' }, actor: admin })).rejects.toMatchObject({ statusCode: 400 })
        })

        it('lists and gets only internal servers', async () => {
            await createInternal()
            await new CreateMcpServerUseCase().execute({ payload: { name: 'mine', url: 'http://fake/mine', type: 'http' }, actor: admin })
            const mine = collection().docs.find((doc: any) => doc.name === 'mine')!

            const page = await new ListInternalMcpsUseCase().execute({ actor: admin })

            expect(page.items.map(item => item.name)).toEqual(['crm'])
            expect(await new GetInternalMcpByIdUseCase().execute({ id: String(mine._id), actor: admin })).toBeNull()
        })

        it('deletes for good, and answers 404 when it does not exist', async () => {
            const created = await createInternal()

            await new DeleteInternalMcpUseCase().execute({ id: String(created._id), actor: admin })
            expect(collection().docs).toHaveLength(0)
            await expect(new DeleteInternalMcpUseCase().execute({ id: String(created._id), actor: admin })).rejects.toMatchObject({ statusCode: 404 })
        })
    })

    describe('what the users can do with them', () => {
        const withExternal = async () => {
            const created = await createInternal()
            await new CreateMcpServerUseCase().execute({ payload: { name: 'mine', url: 'http://fake/mine', type: 'http' }, actor: regular })
            return String(created._id)
        }

        it('never list them', async () => {
            await withExternal()

            const all = await new ListAllMcpServersByUserUseCase().execute({ actor: regular })
            const page = await new ListMcpServersByUserUseCase().execute({ actor: regular })

            expect(all.items.map(item => item.name)).toEqual(['mine'])
            expect(page.items.map(item => item.name)).toEqual(['mine'])
        })

        it('cannot read, update, decide or delete them, not even an admin with the normal use cases', async () => {
            const id = await withExternal()

            for (const actor of [regular, admin]) {
                expect(await new GetMcpServerByIdUseCase().execute({ id, actor })).toBeNull()
                await expect(new UpdateMcpServerUseCase().execute({ id, payload: { name: 'x' }, actor })).rejects.toMatchObject({ statusCode: 404 })
                await expect(new DecideMcpServerTrustUseCase().execute({ id, decision: 'block', actor })).rejects.toMatchObject({ statusCode: 404 })
                await expect(new DeleteMcpServerUseCase().execute({ id, actor })).rejects.toMatchObject({ statusCode: 404 })
            }

            expect(await new DeleteMcpServerUseCase().execute({ id, hardDelete: true, actor: admin })).toEqual({ deletedCount: 0 })
            expect(collection().docs.some((doc: any) => doc.internal)).toBe(true)
        })

        it('cannot mark their own server as internal, when creating or updating', async () => {
            const created = await new CreateMcpServerUseCase().execute({ payload: { name: 'mine', url: 'http://fake/mine', type: 'http', internal: true, enabled: true }, actor: regular })
            expect(created?.internal).toBeUndefined()
            expect(stored().internal).toBeUndefined()

            await new UpdateMcpServerUseCase().execute({ id: String(stored()._id), payload: { internal: true, enabled: true, __v: stored().__v }, actor: regular })
            expect(stored().internal).toBeUndefined()
            expect(stored().enabled).toBeUndefined()
        })
    })

    describe('organizations, groups and credentials', () => {
        const organizationId = new ObjectId().toHexString()
        const otherOrganizationId = new ObjectId().toHexString()
        const groups = { marketing: new ObjectId().toHexString(), finance: new ObjectId().toHexString(), sales: new ObjectId().toHexString() }

        const seed = async () => {
            await createInternal({ name: 'everyone', url: 'http://fake/everyone' } as any)
            await createInternal({ name: 'org-wide', url: 'http://fake/org-wide', organizationId } as any)
            await createInternal({ name: 'marketing-only', url: 'http://fake/marketing', organizationId, groupIds: [groups.marketing] } as any)
            await createInternal({ name: 'finance-or-sales', url: 'http://fake/finance', organizationId, groupIds: [groups.finance, groups.sales] } as any)
            await createInternal({ name: 'other-org', url: 'http://fake/other', organizationId: otherOrganizationId } as any)
            await createInternal({ name: 'off', url: 'http://fake/off', organizationId, enabled: false } as any)
        }

        const names = async (visibility: { organizationId?: string, groupIds?: string[] }) => (await listVisibleInternalMcps(visibility)).map(item => item.name).sort()

        it('stores the organization, the groups and the credential of a server', async () => {
            const created = await createInternal({ ...payload, organizationId, groupIds: [groups.marketing, groups.marketing], credential: { service: 'hubspot' } } as any)

            expect(created).toMatchObject({ groupIds: [groups.marketing], credential: { service: 'hubspot' } })
            expect(String(stored().organizationId)).toBe(organizationId)
            expect(stored().credential).toEqual({ service: 'hubspot' })
        })

        it('refuses groups without an organization, a bad credential and a bad list of groups', async () => {
            await expect(createInternal({ ...payload, groupIds: [groups.marketing] } as any)).rejects.toMatchObject({ statusCode: 400 })
            await expect(createInternal({ ...payload, organizationId, credential: { service: 'hubspot', integrationId: 'x' } } as any)).rejects.toMatchObject({ statusCode: 400 })
            await expect(createInternal({ ...payload, organizationId, credential: {} } as any)).rejects.toMatchObject({ statusCode: 400 })
            await expect(createInternal({ ...payload, organizationId, groupIds: ['', groups.sales] } as any)).rejects.toMatchObject({ statusCode: 400 })
            await expect(createInternal({ ...payload, organizationId: 'nope' } as any)).rejects.toMatchObject({ statusCode: 400 })
            expect(collection().docs).toHaveLength(0)
        })

        it('shows everybody the servers of no organization, and an organization only its own', async () => {
            await seed()

            expect(await names({})).toEqual(['everyone'])
            expect(await names({ organizationId: otherOrganizationId })).toEqual(['everyone', 'other-org'])
            expect(await names({ organizationId })).toEqual(['everyone', 'org-wide'])
        })

        it('shows a server with groups only to the people of one of them', async () => {
            await seed()

            expect(await names({ organizationId, groupIds: [groups.marketing] })).toEqual(['everyone', 'marketing-only', 'org-wide'])
            expect(await names({ organizationId, groupIds: [groups.sales] })).toEqual(['everyone', 'finance-or-sales', 'org-wide'])
            expect(await names({ organizationId, groupIds: [groups.marketing, groups.finance] })).toEqual(['everyone', 'finance-or-sales', 'marketing-only', 'org-wide'])
            expect(await names({ organizationId, groupIds: [new ObjectId().toHexString()] })).toEqual(['everyone', 'org-wide'])
        })

        it('checks one server again for the person, so a disabled or removed one is gone', async () => {
            await seed()
            const marketing = (await listVisibleInternalMcps({ organizationId, groupIds: [groups.marketing] })).find(item => item.name === 'marketing-only')!

            expect(await findVisibleInternalMcp(marketing.id, { organizationId, groupIds: [groups.marketing] })).toMatchObject({ name: 'marketing-only' })
            expect(await findVisibleInternalMcp(marketing.id, { organizationId, groupIds: [groups.sales] })).toBeNull()

            await new UpdateInternalMcpUseCase().execute({ id: marketing.id, payload: { enabled: false }, actor: admin })

            expect(await findVisibleInternalMcp(marketing.id, { organizationId, groupIds: [groups.marketing] })).toBeNull()
        })

        it('changes and clears the organization, the groups and the credential', async () => {
            const created = await createInternal({ ...payload, organizationId, groupIds: [groups.marketing], credential: { service: 'hubspot' } } as any)
            const id = String(created._id)

            await new UpdateInternalMcpUseCase().execute({ id, payload: { groupIds: [groups.sales], credential: { integrationId: 'int-1' } }, actor: admin })

            expect(stored().groupIds).toEqual([groups.sales])
            expect(stored().credential).toEqual({ integrationId: 'int-1' })

            await new UpdateInternalMcpUseCase().execute({ id, payload: { groupIds: [], credential: null }, actor: admin })

            expect(stored().groupIds).toBeUndefined()
            expect(stored().credential).toBeUndefined()
            expect(String(stored().organizationId)).toBe(organizationId)

            await expect(new UpdateInternalMcpUseCase().execute({ id, payload: { organizationId: null, groupIds: [groups.sales] }, actor: admin })).rejects.toMatchObject({ statusCode: 400 })
            await new UpdateInternalMcpUseCase().execute({ id, payload: { organizationId: null }, actor: admin })

            expect(stored().organizationId).toBeUndefined()
        })

        it('lists the servers of one organization', async () => {
            await seed()

            const page = await new ListInternalMcpsUseCase().execute({ actor: admin, organizationId, options: { limit: 20 } })

            expect(page.items.map(item => item.name).sort()).toEqual(['finance-or-sales', 'marketing-only', 'off', 'org-wide'])
        })

        it('never keeps groups or a credential on the server of a user', async () => {
            const created = await new CreateMcpServerUseCase().execute({ payload: { name: 'mine', url: 'http://fake/mine', type: 'http', groupIds: [groups.sales], credential: { service: 'hubspot' } } as any, actor: regular })

            expect(created?.groupIds).toBeUndefined()
            expect(stored().credential).toBeUndefined()

            await new UpdateMcpServerUseCase().execute({ id: String(stored()._id), payload: { groupIds: [groups.sales], credential: { service: 'x' }, __v: stored().__v } as any, actor: regular })

            expect(stored().groupIds).toBeUndefined()
            expect(stored().credential).toBeUndefined()
        })
    })

    describe('approving a server of the catalog', () => {
        const live = { hash: 'manifest-1', tools: [] } as any
        const approve = (id: string, actor = admin) => new ApproveInternalMcpUseCase().execute({ id, actor })

        beforeEach(() => jest.mocked(getIntegrationAccessToken).mockReset())

        it('pins the manifest it reads and returns the server approved', async () => {
            const created = await createInternal()
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)

            const result = await approve(String(created._id))

            expect(result).toMatchObject({ trust: 'approved', approvedHash: 'manifest-1' })
            expect(stored().history[0].hash).toBe('manifest-1')
        })

        it('reads the manifest with the credential of the server and stores no token', async () => {
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'token-9' })
            const created = await createInternal({ ...payload, headers: { 'X-App': 'sofi' }, credential: { integrationId: 'int-1' } } as any)
            const connect = jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)

            await approve(String(created._id))

            expect(connect).toHaveBeenCalledTimes(1)
            expect(JSON.stringify(collection().docs)).not.toContain('token-9')
        })

        it('answers 409 when the credential is not connected and 502 when the server is down', async () => {
            const created = await createInternal({ ...payload, organizationId: new ObjectId().toHexString(), credential: { service: 'hubspot' } } as any)
            jest.mocked(getIntegrationAccessToken).mockRejectedValue({ statusCode: 404 })

            await expect(approve(String(created._id))).rejects.toMatchObject({ statusCode: 409 })

            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 't' })
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockRejectedValue(new Error('down'))

            await expect(approve(String(created._id))).rejects.toMatchObject({ statusCode: 502 })
        })

        it('locks an approved server again when its address or its credential change', async () => {
            const created = await createInternal({ ...payload, credential: { service: 'hubspot' }, organizationId: new ObjectId().toHexString() } as any)
            const id = String(created._id)
            jest.spyOn(McpServer.prototype, 'fetchManifest').mockResolvedValue(live)
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 't' })
            await approve(id)

            await new UpdateInternalMcpUseCase().execute({ id, payload: { name: 'renamed' }, actor: admin })
            expect(stored()).toMatchObject({ trust: 'approved', approvedHash: 'manifest-1' })

            await new UpdateInternalMcpUseCase().execute({ id, payload: { credential: { service: 'salesforce' } }, actor: admin })
            expect(stored()).toMatchObject({ trust: 'locked' })
            expect(stored().approvedHash).toBeUndefined()

            await approve(id)
            await new UpdateInternalMcpUseCase().execute({ id, payload: { url: 'http://fake/new' }, actor: admin })
            expect(stored()).toMatchObject({ trust: 'locked' })
        })

        it('is only for an admin', async () => {
            const created = await createInternal()

            await expect(approve(String(created._id), regular)).rejects.toMatchObject({ statusCode: 403 })
        })
    })

    describe('the headers of a connection', () => {
        const actor: any = { userId: 'user-1', activeOrganizationId: 'org-1' }

        beforeEach(() => jest.mocked(getIntegrationAccessToken).mockReset())

        it('are the ones of the record when there is no credential', async () => {
            expect(await resolveMcpHeaders({ headers: { 'X-App': 'sofi' } }, actor)).toEqual({ 'X-App': 'sofi' })
            expect(getIntegrationAccessToken).not.toHaveBeenCalled()
        })

        it('carry the token of the integration of the person, replacing any authorization header', async () => {
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'mine' })

            const headers = await resolveMcpHeaders({ headers: { authorization: 'Bearer old', 'X-App': 'sofi' }, credential: { service: 'hubspot' } }, actor)

            expect(headers).toEqual({ 'X-App': 'sofi', Authorization: 'Bearer mine' })
            expect(getIntegrationAccessToken).toHaveBeenCalledWith({ actor, service: 'hubspot' })
        })

        it('carry the token of the shared integration and say who asks', async () => {
            jest.mocked(getIntegrationAccessToken).mockResolvedValue({ accessToken: 'shared' })

            const headers = await resolveMcpHeaders({ headers: { 'x-user-id': 'spoofed' }, credential: { integrationId: 'int-1' } }, actor)

            expect(headers).toEqual({ Authorization: 'Bearer shared', 'X-User-Id': 'user-1' })
            expect(jest.mocked(getIntegrationAccessToken).mock.calls[0][0]).toMatchObject({ id: 'int-1' })
        })

        it('tell a person who did not connect from one whose connection was revoked', async () => {
            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce({ statusCode: 404 })
            await expect(resolveMcpHeaders({ credential: { service: 'hubspot' } }, actor)).rejects.toMatchObject({ failure: 'needs_connection' })

            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce({ statusCode: 409 })
            await expect(resolveMcpHeaders({ credential: { service: 'hubspot' } }, actor)).rejects.toMatchObject({ failure: 'revoked' })

            jest.mocked(getIntegrationAccessToken).mockRejectedValueOnce(new Error('timeout'))
            await expect(resolveMcpHeaders({ credential: { service: 'hubspot' } }, actor)).rejects.toThrow('timeout')
        })
    })

    describe('loading them for a run', () => {
        it('returns only the enabled internal servers, with what is needed to connect', async () => {
            await createInternal()
            await createInternal({ name: 'off', url: 'http://fake/off', enabled: false } as any)
            await new CreateMcpServerUseCase().execute({ payload: { name: 'mine', url: 'http://fake/mine', type: 'http' }, actor: regular })

            expect(await listVisibleInternalMcps({})).toEqual([{ id: String(stored()._id), name: 'crm', url: 'http://fake/crm', headers: { Authorization: 'Bearer {{token}}' } }])
        })
    })
})
