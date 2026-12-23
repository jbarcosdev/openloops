import { Logger, Actor } from 'nanosaas/common'
import { ForkStatus, answerForks, cancelForks, listForks } from 'openloops/forks'

/**
 * What a back office screen can do with the forks of a conversation: read the ones that wait with their question, answer them and cancel the rest.
 * The model does the same with the tools `harness_check_forks`, `harness_reply_to_fork` and `harness_cancel_forks`.
 */
async function answer (parentChatId: string) {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const waiting = await listForks({ parentChatId, status: [ForkStatus.AWAITING_PARENT], actor })

    logger.info(waiting.map(fork => ({ id: fork._id, key: fork.key, question: fork.question })), '[Demo] Forks that ask')

    const { answered, skipped } = await answerForks({
        parentChatId,
        forkIds: waiting.map(fork => String(fork._id)),
        message: 'Use the Stripe account of the company, not the personal one',
        actor,
    })

    logger.info({ answered, skipped }, '[Demo] Answers sent')

    const { cancelled } = await cancelForks({ parentChatId, forkIds: skipped, actor })

    logger.info({ cancelled }, '[Demo] Cancelled')
}

answer('6ab56894eb20887d1ef79500')
