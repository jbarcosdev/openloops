import { setMongoDBClientProvider, ObjectId } from 'nanosaas/db'
import { CipherPurpose, dataContext, decrypt } from 'nanosaas/crypto'
import { migrateMcpHeaders } from '../../src/db'
import { McpServer, MCP_HEADER_MASK, buildManifest, toPublicMcpServer } from '@services/mcp-servers/entities'
import { McpServerRepository } from '@services/mcp-servers/repositories'
import { ListMcpServersByUserUseCase } from '@services/mcp-servers/use-cases/list-mcpservers-by-user.use-case'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)
jest.mock('@services/mcp-servers/entities', () => jest.requireActual('@services/mcp-servers/entities'))

const collection = () => fakeMongo.collection('mcp_servers')
const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }
const owner: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }

const decryptedHeaders = (doc: Record<string, any>) => JSON.parse(decrypt(doc.headersCipher, { purpose: CipherPurpose.DATA, context: dataContext('mcp_servers', doc._id, 'headersCipher') }))

type Doc = Record<string, any>

const dbOf = (docs: Doc[]) => {
    const matches = (doc: Doc, filter: Doc): boolean => Object.entries(filter).every(([key, wanted]) => {
        if (wanted?.$exists !== undefined) return (doc[key] !== undefined) === wanted.$exists
        if (wanted?.$gt !== undefined) return String(doc[key]) > String(wanted.$gt)

        return String(doc[key]) === String(wanted)
    })

    return {
        collection: () => ({
            find: (filter: Doc) => ({ sort: () => ({ limit: (size: number) => ({ toArray: async () => docs.filter(doc => matches(doc, filter)).sort((a, b) => String(a._id).localeCompare(String(b._id))).slice(0, size) }) }) }),
            updateOne: async (filter: Doc, update: Doc) => {
                const doc = docs.find(candidate => matches(candidate, filter))
                if (!doc) return { matchedCount: 0 }

                Object.assign(doc, update.$set ?? {})
                for (const key of Object.keys(update.$unset ?? {})) delete doc[key]

                return { matchedCount: 1 }
            },
        }),
    } as any
}

describe('headers of the MCP servers', () => {
    const repository = new McpServerRepository()

    beforeEach(() => fakeMongo.reset())

    it('are stored encrypted and read back as they were written', async () => {
        const server = McpServer.fromJSON({ name: 'crm', url: 'http://fake/crm', type: 'http', headers: { Authorization: 'Bearer secret-1', 'X-App': 'sofi' } })
        await repository.create(server, { ...({} as any), ...require('nanosaas/db').Scope.canEdit(owner) })

        const [doc] = collection().docs

        expect(doc.headers).toBeUndefined()
        expect(doc.headersCipher).toMatch(/^ENC:v2:/)
        expect(JSON.stringify(doc)).not.toContain('secret-1')
        expect(decryptedHeaders(doc)).toEqual({ Authorization: 'Bearer secret-1', 'X-App': 'sofi' })
        expect((await repository.findById(String(doc._id), require('nanosaas/db').Scope.canView(owner)))?.headers).toEqual({ Authorization: 'Bearer secret-1', 'X-App': 'sofi' })
    })

    it('are encrypted again when the server changes, and a legacy plain copy is removed', async () => {
        collection().docs.push({ _id: new ObjectId(), name: 'old', url: 'http://fake/old', type: 'http', headers: { Authorization: 'Bearer plain' }, ownerId: new ObjectId(owner.userId), __v: 1 })
        const scope = require('nanosaas/db').Scope.canEdit(owner)
        const id = String(collection().docs[0]._id)
        const current = await repository.findById(id, scope)

        expect(current?.headers).toEqual({ Authorization: 'Bearer plain' })

        const server = McpServer.fromJSON({ ...current!, name: 'renamed' })
        await repository.update(server, scope, { expectedVersion: current!.__v! })

        const [doc] = collection().docs

        expect(doc.name).toBe('renamed')
        expect(doc.headers).toBeUndefined()
        expect(decryptedHeaders(doc)).toEqual({ Authorization: 'Bearer plain' })
    })

    it('are dropped from the record when the server has none left', async () => {
        const scope = require('nanosaas/db').Scope.canEdit(owner)
        await repository.create(McpServer.fromJSON({ name: 'crm', url: 'http://fake/crm', type: 'http', headers: { A: 'b' } }), scope)
        const id = String(collection().docs[0]._id)
        const current = await repository.findById(id, scope)

        await repository.update(McpServer.fromJSON({ ...current!, headers: {} }), scope, { expectedVersion: current!.__v! })

        expect(collection().docs[0].headersCipher).toBeUndefined()
        expect((await repository.findById(id, scope))?.headers).toBeUndefined()
    })

    describe('migration', () => {
        const seed = () => {
            const first = new ObjectId()
            const second = new ObjectId()
            const empty = new ObjectId()
            const done = new ObjectId()
            collection().docs.push(
                { _id: first, name: 'a', headers: { Authorization: 'Bearer one' } },
                { _id: second, name: 'b', internal: true, headers: { 'X-Key': 'two' } },
                { _id: empty, name: 'c', headers: {} },
                { _id: done, name: 'd', headersCipher: 'ENC:v2:already' },
                { _id: new ObjectId(), name: 'e' },
            )

            return { first, second }
        }

        it('encrypts the plain headers of every record and keeps the ones that are done', async () => {
            const { first, second } = seed()

            const report = await migrateMcpHeaders(dbOf(collection().docs))
            const byId = (id: ObjectId) => collection().docs.find(doc => String(doc._id) === String(id))!

            expect(report).toEqual({ dryRun: false, encrypted: 3, conflicts: 0 })
            expect(decryptedHeaders(byId(first))).toEqual({ Authorization: 'Bearer one' })
            expect(decryptedHeaders(byId(second))).toEqual({ 'X-Key': 'two' })
            expect(collection().docs.every(doc => doc.headers === undefined)).toBe(true)
            expect(collection().docs.find(doc => doc.name === 'd')?.headersCipher).toBe('ENC:v2:already')
        })

        it('changes nothing in a dry run and can run again without changing anything', async () => {
            seed()
            const db = dbOf(collection().docs)

            expect(await migrateMcpHeaders(db, { dryRun: true })).toEqual({ dryRun: true, encrypted: 3, conflicts: 0 })
            expect(collection().docs.filter(doc => doc.headers).length).toBe(3)

            await migrateMcpHeaders(db)

            expect(await migrateMcpHeaders(db)).toEqual({ dryRun: false, encrypted: 0, conflicts: 0 })
        })
    })

    describe('paginated listing', () => {
        it('reveals headers, omits headersCipher, isolates owners, and paginates results sorted by updatedAt desc', async () => {
            const scope = require('nanosaas/db').Scope.canEdit(owner)
            const other: any = { userId: new ObjectId().toHexString(), isAdmin: () => false }
            const otherScope = require('nanosaas/db').Scope.canEdit(other)

            await repository.create(McpServer.fromJSON({ name: 'crm', url: 'http://fake/crm', type: 'http', headers: { Authorization: 'Bearer secret-a' } }), scope)
            await repository.create(McpServer.fromJSON({ name: 'erp', url: 'http://fake/erp', type: 'http', headers: { 'X-Api-Key': 'secret-b' } }), scope)
            await repository.create(McpServer.fromJSON({ name: 'docs', url: 'http://fake/docs', type: 'http' }), scope)
            await repository.create(McpServer.fromJSON({ name: 'foreign', url: 'http://fake/foreign', type: 'http', headers: { Authorization: 'Bearer secret-other' } }), otherScope)

            collection().docs.find(d => d.name === 'docs')!.updatedAt = new Date('2026-12-01T10:00:00Z')
            collection().docs.find(d => d.name === 'crm')!.updatedAt = new Date('2026-12-02T10:00:00Z')
            collection().docs.find(d => d.name === 'erp')!.updatedAt = new Date('2026-12-03T10:00:00Z')

            const useCase = new ListMcpServersByUserUseCase(repository)
            const page1 = await useCase.execute({ options: { page: 1, limit: 2 }, actor: owner })
            const page2 = await useCase.execute({ options: { page: 2, limit: 2 }, actor: owner })

            expect(page1.items.map(item => item.name)).toEqual(['erp', 'crm'])
            expect(page1.hasMore).toBe(true)
            expect(page2.items.map(item => item.name)).toEqual(['docs'])
            expect(page2.hasMore).toBe(false)

            const all = [...page1.items, ...page2.items]
            expect(all.every(item => item.headersCipher === undefined)).toBe(true)
            expect(all.find(item => item.name === 'crm')?.headers).toEqual({ Authorization: 'Bearer secret-a' })
            expect(all.find(item => item.name === 'erp')?.headers).toEqual({ 'X-Api-Key': 'secret-b' })
            expect(all.find(item => item.name === 'docs')?.headers).toBeUndefined()
            expect(JSON.stringify(all)).not.toContain('secret-other')
        })
    })

    describe('public serialization and error redaction', () => {
        it('masks headers and URL credentials, drops headersCipher, history, and copied internals, and keeps latestManifestHash', async () => {
            const scope = require('nanosaas/db').Scope.canEdit(owner)
            const manifest = buildManifest({
                instructions: 'INTERNAL_INSTRUCTIONS_MUST_NOT_LEAK',
                tools: [{ name: 'secret_tool', description: 'desc', inputSchema: { type: 'object', properties: { hiddenArg: { type: 'string' } } } }],
            })

            const entity = McpServer.fromJSON({
                name: 'crm',
                url: 'https://user:urlpass@mcp.example.com/sse?api_key=SECRETKEY&env=prod#fragsecret',
                type: 'http',
                environment: 'production',
                headers: { Authorization: 'Bearer top-secret-jwt', 'X-Api-Key': 'sk-live-secret' },
                trust: 'approved',
                approvedHash: manifest.hash,
                history: [manifest],
                status: 'error',
                lastError: '401 Unauthorized using Bearer top-secret-jwt (sk-live-secret), api_key=SECRETKEY, pass=urlpass',
            })
            entity.mcpClient = { internalClient: true } as any
            await repository.create(entity, scope)

            const { items } = await new ListMcpServersByUserUseCase(repository).execute({ actor: owner })
            const fromProps = toPublicMcpServer(items[0])
            const fromEntity = entity.toPublicJSON()
            const fromCopiedEntity = toPublicMcpServer({ ...entity } as any)
            const rawDocWithCipher = toPublicMcpServer({
                ...items[0],
                headersCipher: 'ENC:v2:should-never-leak',
                headers: { Authorization: 'Bearer top-secret-jwt' },
            })

            for (const pub of [fromProps, fromEntity, fromCopiedEntity]) {
                const json = JSON.stringify(pub)

                expect(pub.name).toBe('crm')
                expect(pub.url).toBe('https://mcp.example.com/sse?api_key=********&env=********')
                expect(pub.type).toBe('http')
                expect(pub.environment).toBe('production')
                expect(pub.trust).toBe('approved')
                expect(pub.approvedHash).toBe(manifest.hash)
                expect(pub.latestManifestHash).toBe(manifest.hash)
                expect(pub.status).toBe('error')
                expect(pub.headers).toEqual({ Authorization: MCP_HEADER_MASK, 'X-Api-Key': MCP_HEADER_MASK })
                expect((pub as any).headersCipher).toBeUndefined()
                expect((pub as any).history).toBeUndefined()
                expect((pub as any).props).toBeUndefined()
                expect((pub as any).mcpClient).toBeUndefined()
                expect((pub as any).ownerId).toBeUndefined()
                expect(pub.lastError).toBe('401 Unauthorized using *** (***), api_key=***, pass=***')

                expect(json).not.toContain('top-secret-jwt')
                expect(json).not.toContain('sk-live-secret')
                expect(json).not.toContain('SECRETKEY')
                expect(json).not.toContain('urlpass')
                expect(json).not.toContain('fragsecret')
                expect(json).not.toContain('INTERNAL_INSTRUCTIONS_MUST_NOT_LEAK')
                expect(json).not.toContain('hiddenArg')
            }

            expect((rawDocWithCipher as any).headersCipher).toBeUndefined()
            expect(JSON.stringify(rawDocWithCipher)).not.toContain('ENC:v2:should-never-leak')
            expect(entity.headers).toEqual({ Authorization: 'Bearer top-secret-jwt', 'X-Api-Key': 'sk-live-secret' })
        })

        it('masks unparseable URLs, omits empty headers, and guards malformed non-object or non-string headers', () => {
            const empty = toPublicMcpServer({ name: 'plain', url: 'not-a-valid-url', type: 'http', headers: {} })
            expect(empty.headers).toBeUndefined()
            expect(empty.url).toBe(MCP_HEADER_MASK)
            expect(empty.latestManifestHash).toBeNull()

            const malformedValue = toPublicMcpServer({
                name: 'bad-val',
                url: 'https://mcp.example.com',
                type: 'http',
                headers: { 'X-Num': 123 as any, Authorization: 'Bearer secret-9999' },
                lastError: 'failed with secret-9999',
            })
            expect(malformedValue.headers).toEqual({ 'X-Num': MCP_HEADER_MASK, Authorization: MCP_HEADER_MASK })
            expect(malformedValue.lastError).toBe('failed with ***')

            const stringHeaders = toPublicMcpServer({ name: 'str', type: 'http', headers: 'secret-raw' as any })
            expect(stringHeaders.headers).toBeUndefined()
            expect(JSON.stringify(stringHeaders)).not.toContain('secret-raw')

            const arrayHeaders = toPublicMcpServer({ name: 'arr', type: 'http', headers: ['secret-item'] as any })
            expect(arrayHeaders.headers).toBeUndefined()
            expect(JSON.stringify(arrayHeaders)).not.toContain('secret-item')
        })

        it('redacts Bearer, Basic, and Token auth credentials while ignoring short or empty values', () => {
            const server = McpServer.fromJSON({
                name: 'crm',
                url: 'https://mcp.example.com/mcp',
                type: 'http',
                headers: {
                    Authorization: 'Bearer secret-token-abc',
                    'X-Basic': 'Basic dXNlcjpwYXNz',
                    'X-Custom': 'Token tok-secret-99',
                    'X-Flag': 'e',
                    'X-Empty-Prefix': 'Bearer ',
                },
            })

            server.markError(
                new Error('connection refused at https://mcp.example.com/mcp: Bearer secret-token-abc, dXNlcjpwYXNz, tok-secret-99; Bearer token missing'),
            )

            expect(server.status).toBe('error')
            expect(server.lastError).toBe('connection refused at [url]: ***, ***, ***; Bearer token missing')
            expect(server.lastError).not.toContain('secret-token-abc')
            expect(server.lastError).not.toContain('dXNlcjpwYXNz')
            expect(server.lastError).not.toContain('tok-secret-99')
        })

        it('replaces a full credentialed URL with [url] and skips short URL credentials in error text', () => {
            const fullUrl = 'https://user:urlpass@mcp.example.com/sse?api_key=SECRETKEY'
            const server = McpServer.fromJSON({ name: 'crm', url: fullUrl, type: 'http' })
            server.markError(new Error(`Connect to ${fullUrl} failed (SECRETKEY / urlpass)`))

            expect(server.lastError).toBe('Connect to [url] failed (*** / ***)')
            expect(server.lastError).not.toContain('SECRETKEY')
            expect(server.lastError).not.toContain('urlpass')

            const shortCredServer = McpServer.fromJSON({
                name: 'short',
                url: 'https://a:p@h.example.com/sse',
                type: 'http',
            })
            shortCredServer.markError(new Error('a bad thing happened at https://a:p@h.example.com/sse'))

            expect(shortCredServer.lastError).toBe('a bad thing happened at [url]')
        })
    })
})
