import { ObjectId } from 'nanosaas/db'
import type { ActorLike } from 'nanosaas/common'
import { imageTranscriber } from '@harness/skills'
import * as models from '@clients/llm/model-resolution'
import { uploadFile } from '@services/files'
import { MemoryFileStorage, useHarness } from '../support'

describe('attachments with a file storage', () => {
    const env = useHarness()
    const storage = new MemoryFileStorage()

    const answer = { actions: [{ tool: 'harness_respond', arguments: { answer: 'done' } }] }
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    const plan = Buffer.from('# Spotify budget\n\nrent: 1200 USD\n')

    const agent = () => env.agent([], [], { files: { storage, retentionDays: 30 } })

    const send = (attachments: any[], chatId?: string, message = 'read this') => agent().run({ input: { message, attachments, ...(chatId ? { chatId } : {}) }, actor: env.user })

    const files = () => env.db.files.all()

    const reads = () => env.actions().filter(action => action.name === 'harness_read_context')

    beforeEach(() => {
        storage.objects.clear()
        storage.calls.put = 0
        storage.calls.get = 0
        storage.calls.delete = 0
    })

    describe('bytes', () => {
        it('keeps the original, links it to the message and leaves no text in the workspace', async () => {
            env.llm.script(answer)

            const result = await send([{ name: 'plan.md', data: plan }])

            expect(result.error).toBeUndefined()

            const [file] = files()
            expect(file).toMatchObject({ name: 'plan.md', size: plan.length, status: 'ready' })
            expect(file.expiresAt).toBeInstanceOf(Date)
            expect(Buffer.from(storage.objects.get(file.storageKey)!)).toEqual(plan)

            expect(env.db.chats.all()[0].messages[0].attachments).toEqual([{ name: 'plan.md', format: 'markdown', chars: plan.length, bytes: plan.length, fileId: String(file._id) }])
            expect(env.workspaceItems()[0]).toMatchObject({ name: 'plan.md', kind: 'file', size: plan.length })
            expect(String(env.workspaceItems()[0].fileId)).toBe(String(file._id))
            expect(env.workspaceItems()[0].content).toBeUndefined()
        })

        it('still gives the model the content of the file in the same message', async () => {
            env.llm.script(answer)

            await send([{ name: 'plan.md', data: plan }])

            expect(JSON.stringify(env.llm.calls[0].messages)).toContain('rent: 1200 USD')
        })

        it('reads a long file of the same run without taking it from the storage again', async () => {
            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { name: 'long.txt', find: 'clausula penal' } }] }, answer)

            await send([{ name: 'long.txt', data: Buffer.from(`START\n${'filler line\n'.repeat(5000)}\n## Sanctions\n\nclausula penal: 500 USD\n`) }])

            expect((reads()[0].output as any).matches[0].record).toContain('clausula penal: 500 USD')
            expect(storage.calls.get).toBe(0)
        })

        it('extracts the file from the storage when a later message asks for it', async () => {
            env.llm.script(answer)
            const first = await send([{ name: 'plan.md', data: plan }])

            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { name: 'plan.md', find: 'rent' } }] }, answer)
            await agent().run({ input: { message: 'what was the rent', chatId: first.data!._id!.toString() }, actor: env.user })

            expect((reads()[0].output as any).matches[0].record).toContain('rent: 1200 USD')
            expect(storage.calls.get).toBe(1)
        })

        it('extracts a file once per run', async () => {
            env.llm.script(answer)
            const first = await send([{ name: 'plan.md', data: plan }])

            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { name: 'plan.md', find: 'rent' } }] }, { actions: [{ tool: 'harness_read_context', arguments: { name: 'plan.md', find: 'budget' } }] }, answer)
            await agent().run({ input: { message: 'what was the rent', chatId: first.data!._id!.toString() }, actor: env.user })

            expect(reads()).toHaveLength(2)
            expect(storage.calls.get).toBe(1)
        })

        it('reads a file of another chat of the same person', async () => {
            env.llm.script(answer)
            const first = await send([{ name: 'plan.md', data: plan }])

            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { chat: first.data!._id!.toString(), name: 'plan.md', find: 'rent' } }] }, answer)
            await agent().run({ input: { message: 'what was the rent in the other chat' }, actor: env.user })

            expect((reads()[0].output as any).matches[0].record).toContain('rent: 1200 USD')
        })

        it('finds a file of another chat by its name', async () => {
            env.llm.script(answer)
            await send([{ name: 'budget-spotify.md', data: plan }])

            env.llm.script({ actions: [{ tool: 'harness_search_in_context', arguments: { query: 'spotify', source: undefined } }] }, answer)
            await agent().run({ input: { message: 'where is the budget' }, actor: env.user })

            const output: any = env.actions().find(action => action.name === 'harness_search_in_context')!.output
            expect(output.matches.map((match: any) => match.name)).toContain('budget-spotify.md')
        })

        it('says so when the original is no longer in the storage', async () => {
            env.llm.script(answer)
            const first = await send([{ name: 'plan.md', data: plan }])
            storage.objects.clear()

            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { name: 'plan.md', find: 'rent' } }] }, answer)
            await agent().run({ input: { message: 'what was the rent', chatId: first.data!._id!.toString() }, actor: env.user })

            expect(reads()[0].status).toBe('failed')
            expect(JSON.stringify(reads()[0])).toContain('could not be read from the storage')
        })

        it('does not store a text that the app already extracted', async () => {
            env.llm.script(answer)

            await send([{ name: 'notes.txt', text: 'plain notes' }])

            expect(files()).toHaveLength(0)
            expect(env.workspaceItems()[0]).toMatchObject({ name: 'notes.txt', content: 'plain notes' })
        })
    })

    describe('references', () => {
        const upload = (name: string, data: Buffer, actor: ActorLike = env.user) => uploadFile({ payload: { name, data }, files: { storage }, actor })

        it('reads a file that was uploaded before, with its own name', async () => {
            env.llm.script(answer)
            const file = await upload('budget.md', plan)

            const result = await send([{ fileId: String(file._id) }])

            expect(result.error).toBeUndefined()
            expect(JSON.stringify(env.llm.calls[0].messages)).toContain('rent: 1200 USD')
            expect(env.db.chats.all()[0].messages[0].attachments).toEqual([{ name: 'budget.md', format: 'markdown', chars: plan.length, bytes: plan.length, fileId: String(file._id) }])
            expect(files()).toHaveLength(1)
            expect(storage.calls.put).toBe(1)
        })

        it('mixes references and bytes in a message', async () => {
            env.llm.script(answer)
            const file = await upload('budget.md', plan)

            await send([{ fileId: String(file._id) }, { name: 'extra.txt', data: Buffer.from('extra') }])

            expect(files().map(entry => entry.name).sort()).toEqual(['budget.md', 'extra.txt'])
            expect(env.workspaceItems().map(item => item.name)).toEqual(['budget.md', 'extra.txt'])
        })

        it('tells the model when the file does not exist', async () => {
            env.llm.script(answer)

            const result = await send([{ fileId: new ObjectId().toString() }])

            expect(result.error).toBeUndefined()
            expect(env.db.chats.all()[0].messages[0].attachments[0]).toMatchObject({ error: 'The file does not exist or has expired' })
        })

        it('says the file does not exist when the id is not valid', async () => {
            env.llm.script(answer)

            const result = await send([{ fileId: 'not-an-id' }])

            expect(result.error).toBeUndefined()
            expect(env.db.chats.all()[0].messages[0].attachments[0]).toMatchObject({ error: 'The file does not exist or has expired' })
        })

        it('gives the id of a stored file that could not be read, so it can be removed', async () => {
            env.llm.script(answer)

            await send([{ name: 'photo.png', data: png }])

            expect(env.db.chats.all()[0].messages[0].attachments[0]).toMatchObject({ error: expect.any(String), fileId: String(files()[0]._id) })
        })

        it('goes on with the other files when the storage fails on one', async () => {
            env.llm.script(answer)
            const put = storage.put.bind(storage)
            let calls = 0
            storage.put = async (key: string, data: Uint8Array) => {
                if (++calls === 2) throw new Error('storage down')
                return put(key, data)
            }

            try {
                const result = await send([{ name: 'a.txt', data: Buffer.from('one') }, { name: 'b.txt', data: Buffer.from('two') }])

                expect(result.error).toBeUndefined()
                expect(env.db.chats.all()[0].messages[0].attachments).toMatchObject([{ name: 'a.txt' }, { name: 'b.txt', error: 'The file could not be saved to the storage' }])
            } finally {
                storage.put = put
            }
        })

        it('does not give the file of another person', async () => {
            env.llm.script(answer)
            const other = { userId: new ObjectId().toString(), profile: { email: 'other@example.com' }, isAdmin: () => false } as unknown as ActorLike
            const file = await upload('private.md', plan, other)

            await send([{ fileId: String(file._id) }])

            expect(env.db.chats.all()[0].messages[0].attachments[0].error).toBe('The file does not exist or has expired')
            expect(JSON.stringify(env.llm.calls[0].messages)).not.toContain('rent: 1200 USD')
        })

        it('does not give a file that expired', async () => {
            env.llm.script(answer)
            const file = await upload('old.md', plan)
            env.db.files.patch(String(file._id), { expiresAt: new Date(Date.now() - 1000) })

            await send([{ fileId: String(file._id) }])

            expect(env.db.chats.all()[0].messages[0].attachments[0].error).toBe('The file does not exist or has expired')
        })

        it('needs the storage of the agent', async () => {
            const result = await env.agent().run({ input: { message: 'read this', attachments: [{ fileId: new ObjectId().toString() }] }, actor: env.user })

            expect(result.error).toContain('files option')
        })

        it('does not accept an attachment with a fileId and bytes', async () => {
            const result = await send([{ fileId: new ObjectId().toString(), data: plan }])

            expect(result.error).toContain('data (bytes), text or a fileId')
        })
    })

    describe('images', () => {
        let transcriber: jest.SpyInstance
        let vision: jest.SpyInstance

        beforeEach(() => {
            vision = jest.spyOn(models, 'supportsImages').mockResolvedValue(true)
            transcriber = jest.spyOn(imageTranscriber as any, 'run').mockResolvedValue({ content: 'Invoice HL-204, total 118.00' })
        })

        afterEach(() => {
            transcriber.mockRestore()
            vision.mockRestore()
        })

        it('keeps the transcription with the file', async () => {
            env.llm.script(answer)

            await send([{ name: 'invoice.png', data: png }])

            expect(files()[0].transcript).toMatchObject({ text: 'Invoice HL-204, total 118.00', version: imageTranscriber.version, model: expect.any(String) })
            expect(env.workspaceItems()[0].content).toBeUndefined()
        })

        it('does not transcribe the same image again', async () => {
            env.llm.script(answer)
            await send([{ name: 'invoice.png', data: png }])

            env.llm.script(answer)
            await send([{ fileId: String(files()[0]._id) }])

            expect(transcriber).toHaveBeenCalledTimes(1)
            expect(JSON.stringify(env.llm.calls[1].messages)).toContain('Invoice HL-204')
        })

        it('transcribes it again when the transcriber changed', async () => {
            env.llm.script(answer)
            await send([{ name: 'invoice.png', data: png }])
            env.db.files.patch(String(files()[0]._id), { transcript: { ...files()[0].transcript, version: '0.0.1' } })
            transcriber.mockResolvedValue({ content: 'Invoice HL-204, total 118.00 USD' })

            env.llm.script(answer)
            await send([{ fileId: String(files()[0]._id) }])

            expect(transcriber).toHaveBeenCalledTimes(2)
            expect(files()[0].transcript).toMatchObject({ text: 'Invoice HL-204, total 118.00 USD', version: imageTranscriber.version })
        })

        it('reads the transcription from the file in a later message', async () => {
            env.llm.script(answer)
            const first = await send([{ name: 'invoice.png', data: png }])

            env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { name: 'invoice.png' } }] }, answer)
            await agent().run({ input: { message: 'what was the total', chatId: first.data!._id!.toString() }, actor: env.user })

            expect((reads()[0].output as any).content).toBe('Invoice HL-204, total 118.00')
            expect(transcriber).toHaveBeenCalledTimes(1)
        })

        it('goes on when the transcription cannot be saved', async () => {
            env.llm.script(answer)
            const { StoredFileRepository } = jest.requireActual('@services/files/repositories')
            jest.spyOn(StoredFileRepository.prototype, 'setTranscript').mockRejectedValue(new Error('db down'))

            const result = await send([{ name: 'invoice.png', data: png }])

            expect(result.error).toBeUndefined()
            expect(JSON.stringify(env.llm.calls[0].messages)).toContain('Invoice HL-204')
        })
    })

    describe('without a storage', () => {
        it('works as before', async () => {
            env.llm.script(answer)

            await env.agent().run({ input: { message: 'read this', attachments: [{ name: 'plan.md', data: plan }] }, actor: env.user })

            expect(files()).toHaveLength(0)
            expect(env.workspaceItems()[0]).toMatchObject({ name: 'plan.md', content: plan.toString() })
        })
    })
})

describe('links to the files', () => {
    const env = useHarness()
    const storage = new MemoryFileStorage()

    const answer = { actions: [{ tool: 'harness_respond', arguments: { answer: 'done' } }] }
    const plan = Buffer.from('# Spotify budget\n\nrent: 1200 USD\n')
    const viewer = 'https://app.example.com/files'

    const agent = (viewerUrl: string | undefined = viewer) => env.agent([], [], { files: { storage, viewerUrl } })

    const first = async () => {
        env.llm.script(answer)
        const result = await agent().run({ input: { message: 'read this', attachments: [{ name: 'plan.md', data: plan }] }, actor: env.user })
        return { chatId: result.data!._id!.toString(), fileId: String(env.db.files.all()[0]._id) }
    }

    beforeEach(() => storage.objects.clear())

    it('gives the model the link of an attached file, made by the harness', async () => {
        const { fileId } = await first()

        expect(JSON.stringify(env.llm.calls[0].messages)).toContain(`https://app.example.com/files/${fileId}`)
    })

    it('does not keep the link in the message', async () => {
        const { fileId } = await first()

        expect(env.db.chats.all()[0].messages[0].attachments[0]).toEqual({ name: 'plan.md', format: 'markdown', chars: plan.length, bytes: plan.length, fileId })
    })

    it('lists the link of the files of the chat in a later message', async () => {
        const { chatId, fileId } = await first()

        env.llm.script(answer)
        await agent().run({ input: { message: 'and now', chatId }, actor: env.user })

        expect(JSON.stringify(env.llm.calls[1].messages)).toContain(`https://app.example.com/files/${fileId}`)
    })

    it('gives the link when the file is read, also from another chat', async () => {
        const { chatId, fileId } = await first()

        env.llm.script({ actions: [{ tool: 'harness_read_context', arguments: { chat: chatId, name: 'plan.md', find: 'rent' } }] }, answer)
        await agent().run({ input: { message: 'what was the rent' }, actor: env.user })

        const output: any = env.actions().find(action => action.name === 'harness_read_context')!.output
        expect(output.link).toBe(`https://app.example.com/files/${fileId}`)
    })

    it('gives the link of a file that a search found', async () => {
        const { fileId } = await first()

        env.llm.script({ actions: [{ tool: 'harness_search_in_context', arguments: { query: 'plan' } }] }, answer)
        await agent().run({ input: { message: 'where is the plan' }, actor: env.user })

        const output: any = env.actions().find(action => action.name === 'harness_search_in_context')!.output
        expect(output.matches.find((match: any) => match.name === 'plan.md').link).toBe(`https://app.example.com/files/${fileId}`)
    })

    it('has no link when the agent has no viewerUrl', async () => {
        await first()
        env.llm.script(answer)

        const plain = env.agent([], [], { files: { storage } })
        const result = await plain.run({ input: { message: 'again', attachments: [{ name: 'other.md', data: plan }] }, actor: env.user })

        expect(result.error).toBeUndefined()
        expect(JSON.stringify(env.llm.calls[1].messages)).not.toContain('"link"')
    })

    it('ignores a slash at the end of the address', async () => {
        env.llm.script(answer)
        await agent('https://app.example.com/files/').run({ input: { message: 'read this', attachments: [{ name: 'plan.md', data: plan }] }, actor: env.user })

        expect(JSON.stringify(env.llm.calls[0].messages)).toContain(`https://app.example.com/files/${String(env.db.files.all()[0]._id)}`)
        expect(JSON.stringify(env.llm.calls[0].messages)).not.toContain('files//')
    })

    it('needs an http or https address without query or fragment', () => {
        for (const value of ['app.example.com/files', 'ftp://app.example.com/files', 'https://app.example.com/files?x=1', 'https://app.example.com/files#top', '']) {
            expect(() => env.agent([], [], { files: { storage, viewerUrl: value } })).toThrow('files.viewerUrl must be')
        }

        expect(() => env.agent([], [], { files: { storage, viewerUrl: 'https://user:secret@app.example.com/files' } })).toThrow('user or a password')
    })

    it('needs a storage with its methods', () => {
        expect(() => env.agent([], [], { files: { storage: {} as any } })).toThrow('files.storage needs')
    })
})
