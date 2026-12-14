import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { Agent, AgentStatus } from 'openloops/core'
import { ImageFormat } from 'openloops/chats'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'
import { Tool } from 'openloops/tools'

/**
 * It records money, so it is destructive: the user sees the figures read from the image before they are saved.
 */
const registerExpenseTool = new Tool({
    name: 'register_expense',
    description: 'Register a purchase invoice as an expense',
    destructive: true,
    parameters: {
        type: 'object',
        properties: {
            supplier: { type: 'string', description: 'Name of the supplier' },
            invoiceNumber: { type: 'string', description: 'Number of the invoice' },
            currency: { type: 'string', description: 'ISO 4217 code. Ask the user when the invoice does not say it' },
            total: { type: 'number', description: 'Total of the invoice, taxes included' },
        },
        required: ['supplier', 'currency', 'total'],
    },
    handler: async ({ supplier, total }: { supplier: string, total: number }) => ({ data: { registered: true, supplier, total } }),
})

/**
 * Sends a PNG, JPEG, GIF or WebP with a message. Pass the path of the photo or screenshot of an invoice as the first argument. The first run asks what the image shows, the second one asks to record it, and the third one confirms the tool.
 */
async function runAgentWithImages () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const path = process.argv[2]
    if (!path) throw new Error('[Demo] pass the path of an image to attach')

    const agent = new Agent({
        loop: new AgiLoop(),
        tools: [registerExpenseTool],
        imageModel: { provider: 'anthropic', model: 'claude-haiku-5-5' },
    })

    const first = await agent.run({
        input: {
            message: 'What is in this image?',
            attachments: [{ name: basename(path), data: await readFile(path) }],
        },
        actor,
    })

    if (first.error) throw new Error(`[Demo] ${first.error}`)

    const sent = first.data?.messages?.filter(message => message.role === 'user').at(-1)?.attachments ?? []

    for (const attachment of sent) {
        if (attachment.error) logger.warn({ file: attachment.name, reason: attachment.error }, '[Demo] A file could not be read')
        else if (attachment.format === ImageFormat.IMAGE) logger.info({ file: attachment.name, chars: attachment.chars }, '[Demo] Image read')
    }

    logger.info(first.data?.lastAnswer, '[Demo] Answer')

    const chatId = String(first.data?._id)

    const second = await agent.run({ input: { chatId, message: 'Register it as an expense' }, actor })

    logger.info(second.data?.lastAnswer, '[Demo] Answer')

    if (second.data?.state?.status !== AgentStatus.AWAITING_USER_CONFIRMATION) return

    const third = await agent.run({ input: { chatId, message: 'yes, the figures are right' }, actor })

    logger.info(third.data?.lastAnswer, '[Demo] Final answer')
}

runAgentWithImages()
