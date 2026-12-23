import { Logger, Actor } from 'nanosaas/common'
import { Agent } from 'openloops/core'
import { AgiLoop } from 'openloops/loops'
import { listForks, countForks } from 'openloops/forks'

/**
 * An agent with forks. The user asks for a job made of independent elements (here, three invoices stored as files) and the model calls `harness_start_forks`.
 * The run stops and asks for one confirmation. After the user confirms, the forks are saved and a worker runs them (see run-fork-worker.ts).
 */
async function startForks () {
    const logger = new Logger()
    const actor = Actor.fromClaims({ userId: '6ab56894eb20887d1ef7942c' })

    const agent = new Agent({
        loop: new AgiLoop(),
        forks: { maxPerGroup: 500, maxDepth: 1 },
    })

    const first = await agent.run({
        input: { message: 'Register the invoices from Stripe, Spotify and Notion that I uploaded this month' },
        actor,
    })

    const chatId = String((first.data as any)._id)

    logger.info({ status: (first.data as any).state?.status }, '[Demo] The agent asks before it starts the forks')

    await agent.run({ input: { message: 'Yes, go ahead', chatId }, actor })

    logger.info(await countForks({ parentChatId: chatId, actor }), '[Demo] Forks by state')
    logger.info((await listForks({ parentChatId: chatId, actor })).map(fork => ({ key: fork.key, status: fork.status })), '[Demo] Forks')
}

startForks()
