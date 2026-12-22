import { Agent, AgentStatus, AGENT_ERROR_CODES, RunLimitReason } from '@harness/index'
import { addRunSpend, runSpend, runWithRunSpend } from '@services/llmcalls/utils/run-spend'
import { useHarness, makeLoop } from '../support'

describe('Limits of a run', () => {
    const env = useHarness()
    let turns: number

    const walking = (spend = 0) => makeLoop({ initialNode: 'a', nodes: { a: async (ctx, harness) => { turns++; addRunSpend(spend); if (turns < 5) harness.setNextNode('a'); else ctx.chat.state.setStatus(AgentStatus.IDLE) } } })
    const walk = (runLimit?: Record<string, unknown>, spend = 0) => new Agent({ loop: walking(spend) }).run({ input: { message: 'x' }, actor: env.user, ...(runLimit ? { runLimit } : {}) } as any)

    beforeEach(() => {
        turns = 0
    })

    it('does not stop a run that sets no limit', async () => {
        const result = await walk(undefined, 1)

        expect(turns).toBe(5)
        expect(result.runLimit).toBeUndefined()
    })

    it('stops the run when what it spent reaches maxCostUsd', async () => {
        const result = await walk({ maxCostUsd: 2 }, 1)

        expect(turns).toBe(2)
        expect(result.runLimit).toEqual({ reason: RunLimitReason.COST, spentUsd: 2 })
        expect(result.data?.state?.status).toBe(AgentStatus.FAILED)
        expect(result.data?.state?.lastError?.code).toBe(AGENT_ERROR_CODES.RUN_COST_LIMIT_REACHED)
    })

    it('stops the run when the deadline passes', async () => {
        const result = await walk({ deadline: new Date(Date.now() - 1) })

        expect(turns).toBe(1)
        expect(result.runLimit?.reason).toBe(RunLimitReason.DEADLINE)
        expect(result.data?.state?.lastError?.code).toBe(AGENT_ERROR_CODES.RUN_DEADLINE_REACHED)
    })

    it('does not count what a previous run spent', async () => {
        await walk({ maxCostUsd: 2 }, 1)
        turns = 0

        const result = await walk({ maxCostUsd: 100 }, 1)

        expect(turns).toBe(5)
        expect(result.runLimit).toBeUndefined()
    })

    it('rejects a limit that is not valid', async () => {
        for (const runLimit of [{ maxCostUsd: 0 }, { maxCostUsd: Number.NaN }, { deadline: new Date('nope') }]) {
            const result = await walk(runLimit)

            expect(result.error).toMatch(/runLimit/)
        }
    })

    it('adds up the spend only inside a run', () => {
        addRunSpend(5)
        expect(runSpend()).toBe(0)
        expect(runWithRunSpend(() => { addRunSpend(1.5); addRunSpend(undefined); addRunSpend(Number.NaN); return runSpend() })).toBe(1.5)
    })
})
