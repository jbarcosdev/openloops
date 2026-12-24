import { migrateHarnessToolNames } from '../../src/db'
import { fakeMongo } from '../support/fake-mongo-client'

const db = { collection: (name: string) => fakeMongo.collection(name) } as any

describe('migrateHarnessToolNames', () => {
    beforeEach(async () => {
        fakeMongo.reset()
        await fakeMongo.collection('agent_actions').insertOne({ name: 'respond', requestedName: 'respond' })
        await fakeMongo.collection('agent_actions').insertOne({ name: 'search_tools', requestedName: 'functions.search_tools' })
        await fakeMongo.collection('agent_actions').insertOne({ name: 'read_file', createdAt: new Date('2026-12-24T10:00:00Z'), deletedAt: new Date() })
        await fakeMongo.collection('agent_actions').insertOne({ name: 'read_file', createdAt: new Date('2026-11-01T10:00:00Z') })
        await fakeMongo.collection('agent_actions').insertOne({ name: 'srv__search_tools' })
        await fakeMongo.collection('agent_actions').insertOne({ name: 'harness_ask_user' })
        await fakeMongo.collection('workspace_items').insertOne({ source: 'save_context' })
        await fakeMongo.collection('workspace_items').insertOne({ source: 'attachment' })
        await fakeMongo.collection('workspace_items').insertOne({ source: 'srv__lookup' })
    })

    it('only counts with the dry run', async () => {
        expect(await migrateHarnessToolNames(db, { dryRun: true })).toEqual({ dryRun: true, actions: 4, workspaceItems: 1 })
        expect(fakeMongo.collection('agent_actions').docs.map(doc => doc.name)).toEqual(['respond', 'search_tools', 'read_file', 'read_file', 'srv__search_tools', 'harness_ask_user'])
    })

    it('gives the names the prefix, also in the deleted records, and leaves the tools of other servers alone', async () => {
        expect(await migrateHarnessToolNames(db)).toEqual({ dryRun: false, actions: 4, workspaceItems: 1 })

        expect(fakeMongo.collection('agent_actions').docs.map(doc => doc.name)).toEqual(['harness_respond', 'harness_search_tools', 'harness_read_file', 'read_file', 'srv__search_tools', 'harness_ask_user'])
        expect(fakeMongo.collection('agent_actions').docs.map(doc => doc.requestedName)).toEqual(['harness_respond', 'functions.search_tools', undefined, undefined, undefined, undefined])
        expect(fakeMongo.collection('workspace_items').docs.map(doc => doc.source)).toEqual(['harness_save_context', 'attachment', 'srv__lookup'])
    })

    it('does not rename a tool that the harness did not have yet when the record was saved', async () => {
        await migrateHarnessToolNames(db)

        expect(fakeMongo.collection('agent_actions').docs.filter(doc => doc.name === 'read_file')).toHaveLength(1)
    })

    it('does nothing the second time', async () => {
        await migrateHarnessToolNames(db)

        expect(await migrateHarnessToolNames(db)).toEqual({ dryRun: false, actions: 0, workspaceItems: 0 })
    })
})
