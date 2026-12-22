import { ObjectId } from 'nanosaas/db'
import { Agent, AgentStatus, AGENT_ERROR_CODES } from '@harness/index'
import { setErrorReporter } from 'nanosaas/common'
import { SpendingQuotaError } from '@services/quotas/spending-quota-error'
import { CheckSpendingQuotasUseCase } from '@services/quotas/use-cases/check-spending-quotas.use-case'
import { spendOrganization } from '@services/llmcalls/utils/spend-attribution'
import { useHarness, makeLoop } from '../support'
import { fakeNano } from '../support/fake-nanosaas'

const reached = () => new SpendingQuotaError({ name: 'free', usedUsd: 1, limitUsd: 1 } as any)

describe('Spending quotas in a run', () => {
    const env = useHarness()
    let check: jest.SpyInstance
    let attributed: (string | undefined)[]

    const loop = () => makeLoop({ initialNode: 'a', nodes: { a: async ctx => { attributed.push(spendOrganization()); ctx.chat.state.setStatus(AgentStatus.IDLE) } } })
    const run = (extra: Record<string, unknown> = {}) => new Agent({ loop: loop() }).run({ input: { message: 'x' }, actor: env.user, ...extra })

    beforeEach(() => {
        attributed = []
        check = jest.spyOn(CheckSpendingQuotasUseCase.prototype, 'execute').mockResolvedValue([])
    })

    afterEach(() => {
        check.mockRestore()
        setErrorReporter(undefined as any)
    })

    it('does not look at the quotas unless the run asks for it', async () => {
        await run()

        expect(check).not.toHaveBeenCalled()
    })

    it('checks them with the plan and the organization and attributes the spend', async () => {
        const organizationId = new ObjectId().toString()
        fakeNano.join(env.user.userId!, organizationId)

        const result = await run({ spendingQuotas: { plan: 'pro' }, organizationId })

        expect(result.error).toBeUndefined()
        expect(check).toHaveBeenCalledWith({ userId: env.user.userId, plan: 'pro', organizationId })
        expect(attributed).toEqual([organizationId])
    })

    it('blocks the run before doing anything when a quota is reached', async () => {
        check.mockRejectedValue(reached())

        const result = await run({ spendingQuotas: {} })

        expect(attributed).toEqual([])
        expect(result.errorCode).toBe(AGENT_ERROR_CODES.SPENDING_QUOTA_REACHED)
        expect(result.spendingQuota?.name).toBe('free')
    })

    it('does not run when the quotas cannot be checked', async () => {
        check.mockRejectedValue(new Error('down'))

        const result = await run({ spendingQuotas: {} })

        expect(attributed).toEqual([])
        expect(result.errorCode).toBe(AGENT_ERROR_CODES.QUOTA_CHECK_FAILED)
    })

    describe('between the iterations of the loop', () => {
        let turns: number

        const walking = () => makeLoop({ initialNode: 'a', nodes: { a: async (ctx, harness) => { turns++; if (turns < 3) harness.setNextNode('a'); else ctx.chat.state.setStatus(AgentStatus.IDLE) } } })
        const walk = (options: { stopOnUsageLimit?: boolean } = {}, extra: Record<string, unknown> = {}) => new Agent({ loop: walking(), ...options }).run({ input: { message: 'x' }, actor: env.user, ...extra })

        beforeEach(() => {
            turns = 0
        })

        it('checks them before the run and before each later iteration by default', async () => {
            await walk({}, { spendingQuotas: {} })

            expect(turns).toBe(3)
            expect(check).toHaveBeenCalledTimes(3)
        })

        it('stops the run when a quota is reached in the middle of it', async () => {
            check.mockResolvedValueOnce([]).mockRejectedValue(reached())

            const result = await walk({}, { spendingQuotas: {} })

            expect(turns).toBe(1)
            expect(result.errorCode).toBe(AGENT_ERROR_CODES.SPENDING_QUOTA_REACHED)
            expect(result.spendingQuota?.name).toBe('free')
            expect(result.data?.state?.status).toBe(AgentStatus.FAILED)
        })

        it('checks them only before the run when stopOnUsageLimit is false', async () => {
            await walk({ stopOnUsageLimit: false }, { spendingQuotas: {} })

            expect(turns).toBe(3)
            expect(check).toHaveBeenCalledTimes(1)
        })

        it('checks them between iterations when stopOnUsageLimit is true', async () => {
            await walk({ stopOnUsageLimit: true }, { spendingQuotas: {} })

            expect(check).toHaveBeenCalledTimes(3)
        })

        it('does not look at them in the middle of a run that did not ask for quotas', async () => {
            await walk()

            expect(check).not.toHaveBeenCalled()
        })
    })
})
