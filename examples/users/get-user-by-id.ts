import { Logger } from 'openloops/common'
import { getUserById } from 'openloops/users'
import { ActorLike } from 'openloops/base'

// Note: return the user without the password field
/**
 * Gets a user by id. The password is never returned.
 */
async function getUserByIdExample () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')

    const result = await getUserById({
        id: '6ab56894eb20887d1ef7942c',
        actor,
    })

    logger.info(result, '[Demo] User:')
}

getUserByIdExample()
