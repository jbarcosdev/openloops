import { Logger, Actor } from 'nanosaas/common'
import { getChatChanges } from 'openloops/chats'

/**
 * Reads only what is new in a chat. Send the `cursor` of the previous answer as `after`.
 * The answer carries the state, so the same call serves to poll a long run, to keep a stream open and to read what the forks of the chat wrote.
 * When `reset` is true the cursor is no longer in the chat (it was compacted): replace the messages you have with the ones you got.
 */
async function followChat (chatId: string) {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    let cursor: string | undefined

    for (let i = 0; i < 3; i++) {
        const changes = await getChatChanges({ id: chatId, after: cursor, actor })

        if (!changes) break

        logger.info({ status: changes.state?.status, reset: changes.reset, news: changes.messages.map(message => `${message.source}: ${message.content}`) }, '[Demo] Changes')

        cursor = changes.cursor

        await new Promise(resolve => setTimeout(resolve, 3_000))
    }
}

followChat('6ab56894eb20887d1ef79500')
