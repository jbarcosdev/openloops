import { listGroupMembers } from 'nanosaas/groups'
import { Scope } from 'nanosaas/db'
import { ConvertCurrencyUseCase } from '@services/exchange-rates/use-cases/convert-currency.use-case'
import { BASE_CURRENCY } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { round } from '@services/llmcalls/utils/usage-totals'
import { LimitMode, LimitTargetType, SpendingLimit } from '../entities'
import { LimitWindowRepository, SpendFilter, SpendRepository } from '../repositories'
import { SpendingLimitStatus } from '../spending-limit-status'
import { resolveWindowRange } from './window-range'

const SHARED_SUBJECT = 'shared'

const SHARED_TIMEZONE = 'UTC'

export interface MeasureContext {
    userId?: string
    timezone: string
    now: Date
}

export interface MeasuredLimit {
    status: SpendingLimitStatus
    pendingStart?: () => Promise<void>
}

export class LimitMeter {
    constructor (
        private readonly windows = new LimitWindowRepository(),
        private readonly spend = new SpendRepository(),
        private readonly convert = new ConvertCurrencyUseCase(),
    ) {}

    async toBase (limit: SpendingLimit): Promise<{ value: number, rate: number }> {
        return this.convert.execute({ from: limit.currency, to: BASE_CURRENCY, amount: limit.amount })
    }

    async measure (limit: SpendingLimit, context: MeasureContext): Promise<MeasuredLimit> {
        const id = String(limit._id)
        const personal = limit.mode === LimitMode.PERSON
        const subject = personal ? context.userId! : SHARED_SUBJECT
        const state = await this.windows.find(id, subject)
        const range = resolveWindowRange(limit.window, state?.startedAt ? new Date(state.startedAt) : undefined, personal ? context.timezone : SHARED_TIMEZONE, context.now)
        const base = await this.toBase(limit)
        const perBase = limit.amount / base.value
        const usedUsd = range.from ? round(await this.spendOf(limit, context, range.from, range.to)) : 0
        const limitUsd = round(base.value)
        const expired = range.expired ?? false
        const starts = range.starts

        return {
            status: {
                id,
                name: limit.name,
                mode: limit.mode,
                target: limit.target,
                window: limit.window,
                currency: limit.currency,
                limit: limit.amount,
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

    private async spendOf (limit: SpendingLimit, context: MeasureContext, from: Date, to?: Date): Promise<number> {
        const filter: SpendFilter = { from, to }

        if (limit.mode === LimitMode.PERSON) return this.spend.total({ ...filter, userIds: [context.userId!] })
        if (limit.target.type === LimitTargetType.ORGANIZATION) return this.spend.total({ ...filter, organizationId: limit.target.id })

        if (limit.target.type === LimitTargetType.GROUP) {
            const members = await listGroupMembers({ organizationId: limit.target.organizationId, groupId: limit.target.id, scope: Scope.system('Add up the spend of the members of a group') })

            return members.length ? this.spend.total({ ...filter, organizationId: limit.target.organizationId, userIds: members.map(member => member.userId) }) : 0
        }

        return this.spend.total(filter)
    }
}
