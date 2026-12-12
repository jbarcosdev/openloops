import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { Agent } from 'openloops/core'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Sends files with a message. Pass the path of a file as the first argument: docx, pptx, xlsx, PDF with text, HTML, CSV, JSON, Markdown or plain text. The second attachment is text that the app already has, and the second question is about the same files without sending them again.
 */
async function runAgentWithAttachments () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const path = process.argv[2]
    if (!path) throw new Error('[Demo] pass the path of a file to attach')

    const agent = new Agent({ loop: new AgiLoop() })

    const first = await agent.run({
        input: {
            message: 'Summarize the file and tell me if it goes against the notes of the meeting',
            attachments: [
                { name: basename(path), data: await readFile(path) },
                { name: 'meeting-notes.txt', text: 'Lumbre Norte agreed to keep the marketing budget of the next quarter under 12,000 USD.' },
            ],
        },
        actor,
    })

    if (first.error) throw new Error(`[Demo] ${first.error}`)

    const sent = first.data?.messages?.filter(message => message.role === 'user').at(-1)?.attachments ?? []

    for (const attachment of sent) {
        if (attachment.error) logger.warn({ file: attachment.name, reason: attachment.error }, '[Demo] A file could not be read')
    }

    logger.info(first.data?.lastAnswer, '[Demo] Answer')

    const second = await agent.run({
        input: {
            message: 'Which figures of the file are the largest?',
            chatId: first.data?._id?.toString(),
        },
        actor,
    })

    logger.info(second.data?.lastAnswer, '[Demo] Answer')
}

runAgentWithAttachments()
