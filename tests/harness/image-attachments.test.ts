import { fastResponder } from '@loops/shared/skills'
import { imageTranscriber } from '@harness/skills'
import { toPiContext } from '@clients/llm/pi-ai-adapter'
import { ImageMimeType } from '@clients/llm/llm-types'
import * as models from '@clients/llm/model-resolution'
import { useHarness } from '../support'

describe('image attachments', () => {
    const env = useHarness()

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    const answer = { actions: [{ tool: 'harness_respond', arguments: { answer: 'done' } }] }

    let transcriber: jest.SpyInstance
    let vision: jest.SpyInstance

    beforeEach(() => {
        vision = jest.spyOn(models, 'supportsImages').mockResolvedValue(true)
        transcriber = jest.spyOn(imageTranscriber as any, 'run').mockResolvedValue({ content: 'Invoice INV-204, total 118.00' })
    })

    afterEach(() => {
        transcriber.mockRestore()
        vision.mockRestore()
    })

    const send = (attachments: any[]) => env.agent().run({ input: { message: 'what is this', attachments }, actor: env.user })

    const message = () => env.db.chats.all()[0].messages[0]

    it('gives the image to the fast responder and keeps its text for later', async () => {
        env.fast.canAnswer = true

        const result = await send([{ name: 'invoice.png', data: png }])

        expect(result.error).toBeUndefined()
        expect((fastResponder.run as jest.Mock).mock.calls[0][0].images).toEqual([{ mimeType: 'image/png', data: png.toString('base64') }])
        expect(env.workspaceItems()[0]).toMatchObject({ name: 'invoice.png', content: 'Invoice INV-204, total 118.00' })
        expect(message().attachments).toEqual([{ name: 'invoice.png', format: 'image', chars: 29, bytes: png.length }])
    })

    it('gives the reasoning engine the text of the image', async () => {
        env.llm.script(answer)

        await send([{ name: 'invoice.png', data: png }])

        expect(JSON.stringify(env.llm.calls[0].messages)).toContain('Invoice INV-204')
        expect(env.llm.calls[0].messages.some(item => 'images' in item)).toBe(false)
    })

    it('leaves the image out of the fast responder when there are other files', async () => {
        env.llm.script(answer)

        await send([{ name: 'invoice.png', data: png }, { name: 'notes.txt', text: 'notes' }])

        expect((fastResponder.run as jest.Mock).mock.calls[0][0].images).toBeUndefined()
        expect(env.workspaceItems().map(item => item.name)).toEqual(['invoice.png', 'notes.txt'])
    })

    it('goes on when the image cannot be read', async () => {
        transcriber.mockRejectedValue(new Error('provider down'))
        env.llm.script(answer)

        const result = await send([{ name: 'invoice.png', data: png }])

        expect(result.error).toBeUndefined()
        expect(message().attachments[0]).toEqual({ name: 'invoice.png', bytes: png.length, error: 'The image could not be read' })
    })

    it('says so when the model cannot read images', async () => {
        vision.mockResolvedValue(false)
        env.llm.script(answer)

        await send([{ name: 'invoice.png', data: png }])

        expect(transcriber).not.toHaveBeenCalled()
        expect(message().attachments[0].error).toContain('cannot read images')
    })

    it('sends the image as a block of the user message', () => {
        const context = toPiContext({ messages: [{ role: 'user', content: 'hi', images: [{ mimeType: ImageMimeType.PNG, data: 'abc' }] }] }, {} as any)

        expect(context.messages[0].content).toEqual([{ type: 'text', text: 'hi' }, { type: 'image', mimeType: 'image/png', data: 'abc' }])
    })
})
