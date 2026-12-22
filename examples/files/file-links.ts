import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { Agent } from 'openloops/core'
import { LocalFileStorage, uploadFile } from 'openloops/files'
import { Logger, Actor } from 'nanosaas/common'
import { AgiLoop } from 'openloops/loops'

/**
 * The agent cites the files it used as links. The harness makes each link by adding the id of the file to `files.viewerUrl`, and the
 * model only copies it, so it cannot invent one. Pass the path of a file as the first argument and look for the link in the answer.
 *
 * The link goes to a page of your frontend, not to the API: see view-file-endpoint.ts for what answers behind it.
 */
async function runWithFileLinks () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    if (!actor) throw new Error('[Demo] current user is not defined')

    const path = process.argv[2]
    if (!path) throw new Error('[Demo] pass the path of a file to upload')

    const files = { storage: new LocalFileStorage({ root: './openloops-files' }), viewerUrl: 'https://app.example.com/files' }

    const agent = new Agent({
        loop: new AgiLoop(),
        files,
    })

    const file = await uploadFile({
        payload: { name: basename(path), data: await readFile(path) },
        files,
        actor,
    })

    const result = await agent.run({
        input: {
            message: 'What is the largest figure of this file? Tell me where you read it',
            attachments: [{ fileId: String(file._id) }],
        },
        actor,
    })

    if (result.error) throw new Error(`[Demo] ${result.error}`)

    logger.info(result.data?.lastAnswer, '[Demo] Answer')
}

runWithFileLinks()
