import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { Agent } from 'openloops/core'
import { LocalFileStorage, uploadFile } from 'openloops/files'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * Keeps the original of a file in a folder of the server. Pass the path of a file as the first argument.
 * The file is uploaded once, and then the agent reads it by its id in two messages, without sending the bytes again.
 */
async function runWithLocalStorage () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const path = process.argv[2]
    if (!path) throw new Error('[Demo] pass the path of a file to upload')

    const files = { storage: new LocalFileStorage({ root: './openloops-files' }), retentionDays: 30 }

    const agent = new Agent({
        loop: new AgiLoop(),
        files,
    })

    const file = await uploadFile({
        payload: { name: basename(path), data: await readFile(path) },
        files,
        actor,
    })

    const first = await agent.run({
        input: {
            message: 'Summarize this file',
            attachments: [{ fileId: String(file._id) }],
        },
        actor,
    })

    if (first.error) throw new Error(`[Demo] ${first.error}`)

    logger.info(first.data?.lastAnswer, '[Demo] Answer')

    const second = await new Agent({ loop: new AgiLoop(), files }).run({
        input: {
            message: 'Which figures of the file are the largest?',
            chatId: first.data?._id?.toString(),
        },
        actor,
    })

    logger.info(second.data?.lastAnswer, '[Demo] Answer')
}

runWithLocalStorage()
