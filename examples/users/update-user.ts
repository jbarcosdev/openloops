import { Logger } from 'openloops/common'
import { updateUser } from 'openloops/users'
import { ActorLike } from 'openloops/base'

/**
 * Updates the profile of the user. To change the password use `changePassword`.
 */
async function updateUserExample () {
    const logger = new Logger()
    const actor = await ActorLike.asyncFromDB('6ab56894eb20887d1ef7942c')
    

    const result = await updateUser({
        id: '6ab56894eb20887d1ef7942c',
        payload: {
            firstName: 'Jose',
            lastName: 'Developer',
        },
        actor,
    })

    logger.info(result, '[Demo] Updated user:')
}

updateUserExample()
