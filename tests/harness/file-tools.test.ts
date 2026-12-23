import { uploadFile } from '@services/files'
import { MemoryFileStorage, act, say, useHarness } from '../support'

describe('the file tools', () => {
    const env = useHarness()
    const storage = new MemoryFileStorage()
    const agent = (options: Record<string, any> = {}) => env.agent([], [], { files: { storage, ...options } })
    const upload = (name: string) => uploadFile({ payload: { name, mimeType: 'text/plain', data: Buffer.from('rent: 1200 USD') }, files: { storage }, actor: env.user })

    beforeEach(() => storage.objects.clear())

    it('lists the stored files of the user with their ids and links', async () => {
        const file = await upload('spotify-budget.txt')
        env.llm.script({ actions: [act('list_files', {})] }, say('You have one file'))

        await env.send(agent({ viewerUrl: 'https://app.example.com/files' }), 'what files do I have?')

        const result = JSON.stringify(env.actions().find(action => action.name === 'list_files'))

        expect(result).toContain('spotify-budget.txt')
        expect(result).toContain(`"file_id":"${String(file._id)}"`)
        expect(result).toContain(`https://app.example.com/files/${String(file._id)}`)
        expect(result).not.toContain('storageKey')
    })

    it('does not offer the tool without the files option', async () => {
        env.llm.script(say('hi'))
        await env.send(env.agent(), 'hello')

        expect(JSON.stringify(env.llm.call(0).toolList)).not.toContain('list_files')
    })

    it('does not change the tools of the caller', () => {
        const tools: any[] = []

        agent()
        env.agent(tools, [], { files: { storage } })

        expect(tools).toHaveLength(0)
    })
})
