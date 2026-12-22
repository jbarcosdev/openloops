import { createForkRunner } from 'openloops/forks'
import type { ForkClaim } from 'openloops/forks'

/** Your own helper: an asynchronous invoke of a function of your platform (for example `InvokeCommand` with `InvocationType: 'Event'` in AWS Lambda). */
declare function invokeAsync (name: string, payload: unknown): Promise<void>

/**
 * The same forks on a platform where a function lives a limited time (a Lambda of 15 minutes, for example).
 *
 * The scheduler function calls `tick` on a timer: it claims the forks that can start and hands each one to another function through `launch`, then wakes the parents that have news.
 * The worker function calls `execute` for one fork with a `deadline` before its own timeout: a fork that is not finished goes back to pending without losing an attempt, and the next tick launches it again.
 */
const runner = createForkRunner({
    agent: { maxIterations: 30 },
    maxConcurrent: 3,
    launch: claim => invokeAsync('fork-worker', claim),
})

export async function scheduler () {
    await runner.tick()
}

export async function worker (claim: ForkClaim, timeoutMs: number) {
    const safetyMarginMs = 30_000

    await runner.execute(claim, new Date(Date.now() + timeoutMs - safetyMarginMs))
}
