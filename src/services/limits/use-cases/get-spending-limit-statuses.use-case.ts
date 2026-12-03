import { listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { Scope } from 'nanosaas/db'
import { resolveTimezone } from '@services/llmcalls/utils/usage-periods'
import { LimitMode, LimitTargetType, SpendingLimit } from '../entities'
import { SpendingLimitRepository } from '../repositories'
import { SpendingLimitStatus } from '../spending-limit-status'
import { LimitMeter, MeasuredLimit } from '../utils/measure-limit'

const SCOPE_REASON = 'Know which spending limits apply to a person'

export interface Params {
    userId: string
    plan?: string
    organizationId?: string
    now?: Date
}

export type Output = SpendingLimitStatus[]

interface Person extends Params {
    groupIds: string[]
}

export class GetSpendingLimitStatusesUseCase {
    constructor (
        private readonly repository = new SpendingLimitRepository(),
        private readonly meter = new LimitMeter(),
    ) {}

    async execute (params: Params): Promise<Output> {
        return (await this.measure(params)).map(measured => measured.status)
    }

    async measure (params: Params): Promise<MeasuredLimit[]> {
        if (!params.userId) throw new Error('[Spending limit] userId is required')

        const limits = (await this.repository.findEnabled()).map(item => SpendingLimit.fromJSON(item))

        if (!limits.length) return []

        const person: Person = { ...params, groupIds: await this.groupsOf(params, limits) }
        const applicable = [...await this.personal(limits, person), ...this.shared(limits, person)]

        if (!applicable.length) return []

        const context = { userId: person.userId, timezone: await this.timezoneOf(person.userId), now: person.now ?? new Date() }

        return Promise.all(applicable.map(limit => this.meter.measure(limit, context)))
    }

    private async groupsOf ({ userId, organizationId }: Params, limits: SpendingLimit[]): Promise<string[]> {
        if (!organizationId || !limits.some(limit => limit.target.type === LimitTargetType.GROUP)) return []

        const groups = await listGroupsOfUser({ organizationId, userId, scope: Scope.system(SCOPE_REASON) })

        return groups.map(group => String(group._id))
    }

    private async timezoneOf (userId: string): Promise<string> {
        const user = await getUserById({ id: userId, scope: Scope.system(SCOPE_REASON) })

        return resolveTimezone(user?.preferences?.timezone?.ianaIdentifier)
    }

    private async personal (limits: SpendingLimit[], person: Person): Promise<SpendingLimit[]> {
        const own = limits.filter(limit => limit.mode === LimitMode.PERSON)
        const of = (type: LimitTargetType, matches: (id: string) => boolean) => own.filter(limit => limit.target.type === type && matches(limit.target.id!))

        const user = of(LimitTargetType.USER, id => id === person.userId)
        if (user.length) return user

        const groups = of(LimitTargetType.GROUP, id => person.groupIds.includes(id))
        if (groups.length) return this.highestPerWindow(groups)

        const plan = of(LimitTargetType.PLAN, id => id === person.plan)
        if (plan.length) return plan

        return own.filter(limit => limit.target.type === LimitTargetType.EVERYONE)
    }

    private async highestPerWindow (limits: SpendingLimit[]): Promise<SpendingLimit[]> {
        const highest = new Map<string, { limit: SpendingLimit, value: number }>()

        for (const limit of limits) {
            const key = `${limit.window.type}:${limit.window.hours ?? ''}`
            const { value } = await this.meter.toBase(limit)

            if (value > (highest.get(key)?.value ?? 0)) highest.set(key, { limit, value })
        }

        return [...highest.values()].map(item => item.limit)
    }

    private shared (limits: SpendingLimit[], person: Person): SpendingLimit[] {
        return limits.filter(limit => limit.mode === LimitMode.SHARED && (
            limit.target.type === LimitTargetType.EVERYONE
            || (limit.target.type === LimitTargetType.ORGANIZATION && limit.target.id === person.organizationId)
            || (limit.target.type === LimitTargetType.GROUP && person.groupIds.includes(limit.target.id!))
        ))
    }
}
