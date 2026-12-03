import { listGroupMembers } from 'nanosaas/groups'
import { Scope } from 'nanosaas/db'
import { ConvertCurrencyUseCase } from '@services/exchange-rates/use-cases/convert-currency.use-case'
import { BASE_CURRENCY } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { round } from '@services/llmcalls/utils/usage-totals'
import { QuotaMode, QuotaTargetType, SpendingQuota } from '../entities'
import { QuotaWindowRepository, SpendFilter, SpendRepository } from '../repositories'
import { SpendingQuotaStatus } from '../spending-quota-status'
import { resolveWindowRange } from './window-range'

const SHARED_SUBJECT = 'shared'

const SHARED_TIMEZONE = 'UTC'

export interface MeasureContext {
    userId?: string
    timezone: string
    now: Date
}

export interface MeasuredQuota {
    status: SpendingQuotaStatus
    pendingStart?: () => Promise<void>
}

export class QuotaMeter {
    constructor (
        private readonly windows = new QuotaWindowRepository(),
        private readonly spend = new SpendRepository(),
        private readonly convert = new ConvertCurrencyUseCase(),
    ) {}

    async toBase (quota: SpendingQuota): Promise<{ value: number, rate: number }> {
        return this.convert.execute({ from: quota.currency, to: BASE_CURRENCY, amount: quota.amount })
    }

    async measure (quota: SpendingQuota, context: MeasureContext): Promise<MeasuredQuota> {
        const id = String(quota._id)
        const personal = quota.mode === QuotaMode.PERSON
        const subject = personal ? context.userId! : SHARED_SUBJECT
        const state = await this.windows.find(id, subject)
        const range = resolveWindowRange(quota.window, state?.startedAt ? new Date(state.startedAt) : undefined, personal ? context.timezone : SHARED_TIMEZONE, context.now)
        const base = await this.toBase(quota)
        const perBase = quota.amount / base.value
        const usedUsd = range.from ? round(await this.spendOf(quota, context, range.from, range.to)) : 0
        const limitUsd = round(base.value)
        const expired = range.expired ?? false
        const starts = range.starts

        return {
            status: {
                id,
                name: quota.name,
                mode: quota.mode,
                target: quota.target,
                window: quota.window,
                currency: quota.currency,
                limit: quota.amount,
                used: round(usedUsd * perBase),
                limitUsd,
                usedUsd,
                percentage: expired ? 100 : Math.min(100, round(usedUsd / base.value * 100, 2)),
                exhausted: expired || usedUsd >= limitUsd,
                expired,
                ...(range.resetsAt ? { resetsAt: range.resetsAt } : {}),
            },
            ...(starts ? { pendingStart: () => this.windows.start(id, subject, starts) } : {}),
        }
    }

    private async spendOf (quota: SpendingQuota, context: MeasureContext, from: Date, to?: Date): Promise<number> {
        const filter: SpendFilter = { from, to }

        if (quota.mode === QuotaMode.PERSON) return this.spend.total({ ...filter, userIds: [context.userId!] })
        if (quota.target.type === QuotaTargetType.ORGANIZATION) return this.spend.total({ ...filter, organizationId: quota.target.id })

        if (quota.target.type === QuotaTargetType.GROUP) {
            const members = await listGroupMembers({ organizationId: quota.target.organizationId, groupId: quota.target.id, scope: Scope.system('Add up the spend of the members of a group') })

            return members.length ? this.spend.total({ ...filter, organizationId: quota.target.organizationId, userIds: members.map(member => member.userId) }) : 0
        }

        return this.spend.total(filter)
    }
}
