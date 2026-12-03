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
})
