import { MemoryFileStorage, useHarness } from '../support'

describe('limits of attachments and files', () => {
    const env = useHarness()
    const storage = new MemoryFileStorage()

    const answer = { actions: [{ tool: 'harness_respond', arguments: { answer: 'done' } }] }
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

    const send = (agent: ReturnType<typeof env.agent>, attachments: any[]) => agent.run({ input: { message: 'read this', attachments }, actor: env.user })

    const attachments = () => env.db.chats.all()[0].messages[0].attachments

    describe('attachments', () => {
        it('takes ten per message by default and as many as the config says', async () => {
            const many = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `a${index}.txt`, text: 'x' }))

            env.llm.script(answer)
            await expect(send(env.agent(), many(11))).resolves.toMatchObject({ error: expect.stringContaining('at most 10') })

            env.llm.script(answer)
            const result = await send(env.agent([], [], { attachments: { maxAttachments: 12 } }), many(11))
            expect(result.error).toBeUndefined()
            expect(attachments()).toHaveLength(11)
        })

        it('cuts the text at maxTextChars and says so', async () => {
            env.llm.script(answer)

            await send(env.agent([], [], { attachments: { maxTextChars: 5 } }), [{ name: 'a.txt', text: 'abcdefghij' }])

            expect(attachments()[0]).toMatchObject({ chars: 5, truncated: true })
        })

        it('rejects an image larger than maxImageBytes', async () => {
            env.llm.script(answer)

            await send(env.agent([], [], { attachments: { maxImageBytes: 8 } }), [{ name: 'photo.png', data: png }])

            expect(attachments()[0].error).toContain('The image is larger than')
        })

        it('rejects a limit that is not a whole number greater than 0', () => {
            for (const value of [0, -1, 1.5, Number.NaN]) {
                expect(() => env.agent([], [], { attachments: { maxAttachments: value } })).toThrow('attachments.maxAttachments')
            }
        })
    })

    describe('files', () => {
        it('rejects a file larger than maxFileBytes', async () => {
            env.llm.script(answer)

            await send(env.agent([], [], { files: { storage, maxFileBytes: 4 }, attachments: { maxImageBytes: 4 } }), [{ name: 'a.txt', data: Buffer.from('abcdef') }])

            expect(attachments()[0].error).toBe('The file could not be saved to the storage')
            expect(env.db.files.all()).toHaveLength(0)
        })

        it('does not accept an image limit above the file limit', () => {
            expect(() => env.agent([], [], { files: { storage, maxFileBytes: 1_000_000 }, attachments: { maxImageBytes: 2_000_000 } })).toThrow('maxImageBytes cannot be greater')
        })

        it('rejects a limit that is not a whole number greater than 0', () => {
            for (const value of [0, -1, 1.5]) {
                expect(() => env.agent([], [], { files: { storage, maxPendingUploads: value } })).toThrow('files.maxPendingUploads')
            }
        })

        it('does not purge an upload while its url still works', () => {
            expect(() => env.agent([], [], { files: { storage, uploadUrlSeconds: 7200, pendingMinutes: 60 } })).toThrow('files.pendingMinutes')
        })

        it('does not give a download url longer than the maximum', () => {
            expect(() => env.agent([], [], { files: { storage, downloadUrlSeconds: 600, maxDownloadUrlSeconds: 300 } })).toThrow('files.downloadUrlSeconds')
        })
    })
})
