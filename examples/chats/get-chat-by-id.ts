import { Logger } from 'openloops/common'
import { ActorLike } from 'openloops/base'
import { getChatById } from 'openloops/chats'

/**
 * Gets a chat with its messages.
 */
async function getChat () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getChatById({
        id: '6abc454162624f9e01929cd8',
        actor,
    })

    logger.info(result?.messages, '[Demo] Messages')
}

/**
 * Gets only the state of a chat, with `select`, which is lighter. Use it to know if a run is still going or is waiting for the user.
 */
async function getChatStatus () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getChatById({
        id: '6abc454162624f9e01929cd8',
        select: { state: 1 },
        actor,
    })

    logger.info(result?.state, '[Demo] Chat state')
}

getChat()

// getChatStatus()
