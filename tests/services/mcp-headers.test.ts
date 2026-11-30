import { setMongoDBClientProvider, ObjectId } from 'nanosaas/db'
import { CipherPurpose, dataContext, decrypt } from 'nanosaas/crypto'
import { migrateMcpHeaders } from '../../src/db'
import { McpServer } from '@services/mcp-servers/entities'
import { McpServerRepository } from '@services/mcp-servers/repositories'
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
})
