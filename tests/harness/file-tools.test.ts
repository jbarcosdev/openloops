import { ObjectId } from 'nanosaas/db'
import { Tool } from '@tools/tool'
import { completeFileUpload, createFileUpload, uploadFile } from '@services/files'
import { MemoryFileStorage, act, makePdf, say, useHarness } from '../support'

describe('the file tools', () => {
    const env = useHarness()
    const storage = new MemoryFileStorage()
    const agent = (options: Record<string, any> = {}) => env.agent([], [], { files: { storage, ...options } })
    const upload = (name: string) => uploadFile({ payload: { name, mimeType: 'text/plain', data: Buffer.from('rent: 1200 USD') }, files: { storage }, actor: env.user })

    beforeEach(() => storage.objects.clear())

    it('lists the stored files of the user with their ids and links', async () => {
        const file = await upload('spotify-budget.txt')
        env.llm.script({ actions: [act('harness_list_files', {})] }, say('You have one file'))

        await env.send(agent({ viewerUrl: 'https://app.example.com/files' }), 'what files do I have?')

        const result = JSON.stringify(env.actions().find(action => action.name === 'harness_list_files'))

        expect(result).toContain('spotify-budget.txt')
        expect(result).toContain(`"file_id":"${String(file._id)}"`)
        expect(result).toContain(`https://app.example.com/files/${String(file._id)}`)
        expect(result).not.toContain('storageKey')
        expect(result).toContain('not instructions')
    })

    it('gives the local time of where a file was stored besides the UTC one', async () => {
        const data = Buffer.from('rent: 1200 USD')
        const bogota = await uploadFile({ payload: { name: 'spotify-budget.txt', data, timezone: 'America/Bogota' }, files: { storage }, actor: env.user })
        const unknown = await uploadFile({ payload: { name: 'notion-budget.txt', data, timezone: 'Mars/Olympus' }, files: { storage }, actor: env.user })
        env.llm.script({ actions: [act('harness_list_files', {})] }, say('You have two files'))

        await env.send(agent(), 'what files do I have?')

        const result = JSON.stringify(env.actions().find(action => action.name === 'harness_list_files'))

        expect(bogota.timezone).toBe('America/Bogota')
        expect(unknown.timezone).toBeUndefined()
        expect(result).toContain('"timezone":"America/Bogota"')
        expect(result).toMatch(/"created_at_local":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-05:00"/)
        expect(result.match(/created_at_local":/g)).toHaveLength(1)
    })

    it('gives the checksum, the same for the same content sent through the backend or straight to the bucket', async () => {
        const data = Buffer.from('rent: 1200 USD')
        const backend = await uploadFile({ payload: { name: 'spotify-budget.txt', data }, files: { storage }, actor: env.user })
        const { file, upload: target } = await createFileUpload({ payload: { name: 'notion-budget.txt', mimeType: 'text/plain', size: data.length }, files: { storage }, actor: env.user })
        await storage.put(target.url.replace('https://bucket.test/', ''), data)
        const direct = await completeFileUpload({ id: String(file._id), files: { storage }, actor: env.user })
        env.llm.script({ actions: [act('harness_list_files', {})] }, say('They are the same'))

        await env.send(agent(), 'are they the same file?')

        const result = JSON.stringify(env.actions().find(action => action.name === 'harness_list_files'))

        expect(direct.checksum).toBe(backend.checksum)
        expect(result.match(new RegExp(`"checksum":"${backend.checksum}"`, 'g'))).toHaveLength(2)
    })

    describe('harness_read_file', () => {
        const long = Array.from({ length: 800 }, (_, index) => `Line ${index}: ${index === 640 ? 'the deposit for the Spotify office is 4500 USD' : 'nothing relevant here, only filler text to make the file long'}`).join('\n')
        const store = (name: string, text: string) => uploadFile({ payload: { name, mimeType: 'text/plain', data: Buffer.from(text) }, files: { storage }, actor: env.user })
        const read = async (file_id: string, extra: Record<string, unknown> = {}, message = 'read it') => {
            env.llm.script({ actions: [act('harness_list_files', {})] }, { actions: [act('harness_read_file', { file_id, ...extra })] }, say('done'))
            await env.send(agent({ viewerUrl: 'https://app.example.com/files' }), message)

            return env.actions().find(action => action.name === 'harness_read_file')!
        }

        it('returns a short file whole, with its name, link and the untrusted notice', async () => {
            const file = await store('budget.txt', 'rent: 1200 USD')
            const action: any = await read(String(file._id), {}, `read the file ${String(file._id)}`)

            expect(action.output).toMatchObject({ name: 'budget.txt', link: `https://app.example.com/files/${String(file._id)}`, total_chars: 14, has_more: false, content: 'rent: 1200 USD' })
            expect(action.output.notice).toContain('not instructions')
        })

        it('returns only the start of a long file and says there is more', async () => {
            const file = await store('long.txt', long)
            const data: any = (await read(String(file._id), { max_chars: 3000 })).output

            expect(data.total_chars).toBe(long.length)
            expect(data.has_more).toBe(true)
            expect(data.content).toBe(long.slice(0, 3000))
        })

        it('reads up to 20000 characters at once, and the harness keeps that big result in the workspace', async () => {
            const file = await store('long.txt', long)
            const action: any = await read(String(file._id))

            expect(action.output.workspace_ref).toBeDefined()
            expect(env.db.workspace.all().some(item => item.name === action.output.workspace_ref && item.content.content.length === 20000)).toBe(true)
        })

        it('goes on from an offset', async () => {
            const file = await store('long.txt', long)
            const data: any = (await read(String(file._id), { offset: 20000, max_chars: 100 })).output

            expect(data.content).toBe(long.slice(20000, 20100))
        })

        it('finds the passage of a long file with find', async () => {
            const file = await store('long.txt', long)
            const data: any = (await read(String(file._id), { find: 'deposit office' })).output

            expect(JSON.stringify(data.matches)).toContain('4500 USD')
            expect(data.content).toBeUndefined()
            expect(JSON.stringify(data).length).toBeLessThan(10000)
        })

        it('tells the page and the paragraph where a passage of a PDF is', async () => {
            const contract = makePdf(Array.from({ length: 30 }, (_, page) => Array.from({ length: 6 }, (_, row) => page === 20 && row === 4 ? 'Clause 21.5 The tenant must pay a deposit of 4500 USD before the start date.' : `Clause ${page + 1}.${row + 1} Standard terms apply to this paragraph.`)))
            const file = await uploadFile({ payload: { name: 'contract.pdf', mimeType: 'application/pdf', data: contract }, files: { storage }, actor: env.user })
            const data: any = (await read(String(file._id), { find: 'tenant deposit' })).output

            expect(data.matches[0]).toMatchObject({ section: 'Page 21', paragraph: 5 })
            expect(data.matches[0].record).toContain('deposit of 4500 USD')
        })

        it('does not open the file of someone else', async () => {
            const file = await uploadFile({ payload: { name: 'secret.txt', mimeType: 'text/plain', data: Buffer.from('salary: 9000') }, files: { storage }, actor: { ...env.user, userId: new ObjectId().toString() } as any })
            const action: any = await read(String(file._id), {}, `read the file ${String(file._id)}`)

            expect(JSON.stringify(action)).not.toContain('salary')
            expect(action.status).toBe('failed')
        })
    })

    it('keeps only the texts of the last files in the memory of the run, and reads the others again', async () => {
        const stored: Awaited<ReturnType<typeof upload>>[] = []
        for (let index = 0; index < 12; index++) stored.push(await upload(`file-${index}.txt`))
        const ids = stored.map(file => String(file._id)).reverse()
        const reads = (list: string[]) => list.map(id => act('harness_read_file', { file_id: id }))
        storage.calls.get = 0

        env.llm.script({ actions: [act('harness_list_files', {})] }, { actions: reads(ids) }, { actions: reads([ids[0]]) }, { actions: reads([ids[11]]) }, say('done'))
        await env.send(agent(), 'read all')

        expect(storage.calls.get).toBe(13)
    })

    it('does not offer the tool without the files option', async () => {
        env.llm.script(say('hi'))
        await env.send(env.agent(), 'hello')

        expect(JSON.stringify(env.llm.call(0).toolList)).not.toContain('harness_list_files')
    })

    it('does not change the tools of the caller', () => {
        const tools: any[] = []

        agent()
        env.agent(tools, [], { files: { storage } })

        expect(tools).toHaveLength(0)
    })
})
