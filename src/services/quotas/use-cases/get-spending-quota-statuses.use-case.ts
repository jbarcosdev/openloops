import { listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { Scope } from 'nanosaas/db'
import { resolveTimezone } from '@services/llmcalls/utils/usage-periods'
import { QuotaMode, QuotaTargetType, SpendingQuota } from '../entities'
import { SpendingQuotaRepository } from '../repositories'
import { SpendingQuotaStatus } from '../spending-quota-status'
import { QuotaMeter, MeasuredQuota } from '../utils/measure-quota'

const SCOPE_REASON = 'Know which spending quotas apply to a person'

export interface Params {
    userId: string
    plan?: string
    organizationId?: string
    now?: Date
}

export type Output = SpendingQuotaStatus[]

interface Person extends Params {
    groupIds: string[]
}

export class GetSpendingQuotaStatusesUseCase {
    constructor (
        private readonly repository = new SpendingQuotaRepository(),
        private readonly meter = new QuotaMeter(),
    ) {}

    async execute (params: Params): Promise<Output> {
        return (await this.measure(params)).map(measured => measured.status)
    }

    async measure (params: Params): Promise<MeasuredQuota[]> {
        if (!params.userId) throw new Error('[Spending quota] userId is required')

        const quotas = (await this.repository.findEnabled()).map(item => SpendingQuota.fromJSON(item))

        if (!quotas.length) return []

        const person: Person = { ...params, groupIds: await this.groupsOf(params, quotas) }
        const applicable = [...await this.personal(quotas, person), ...this.shared(quotas, person)]

        if (!applicable.length) return []

        const context = { userId: person.userId, timezone: await this.timezoneOf(person.userId), now: person.now ?? new Date() }

        return Promise.all(applicable.map(quota => this.meter.measure(quota, context)))
    }

    private async groupsOf ({ userId, organizationId }: Params, quotas: SpendingQuota[]): Promise<string[]> {
        if (!organizationId || !quotas.some(quota => quota.target.type === QuotaTargetType.GROUP)) return []

        const groups = await listGroupsOfUser({ organizationId, userId, scope: Scope.system(SCOPE_REASON) })

        return groups.map(group => String(group._id))
    }

    private async timezoneOf (userId: string): Promise<string> {
        const user = await getUserById({ id: userId, scope: Scope.system(SCOPE_REASON) })

        return resolveTimezone(user?.preferences?.timezone?.ianaIdentifier)
    }

    private async personal (quotas: SpendingQuota[], person: Person): Promise<SpendingQuota[]> {
        const own = quotas.filter(quota => quota.mode === QuotaMode.PERSON)
        const of = (type: QuotaTargetType, matches: (id: string) => boolean) => own.filter(quota => quota.target.type === type && matches(quota.target.id!))

        const user = of(QuotaTargetType.USER, id => id === person.userId)
        if (user.length) return user

        const groups = of(QuotaTargetType.GROUP, id => person.groupIds.includes(id))
        if (groups.length) return this.highestPerWindow(groups)

        const plan = of(QuotaTargetType.PLAN, id => id === person.plan)
        if (plan.length) return plan

        return own.filter(quota => quota.target.type === QuotaTargetType.EVERYONE)
    }

    private async highestPerWindow (quotas: SpendingQuota[]): Promise<SpendingQuota[]> {
        const highest = new Map<string, { quota: SpendingQuota, value: number }>()

        for (const quota of quotas) {
            const key = `${quota.window.type}:${quota.window.hours ?? ''}`
            const { value } = await this.meter.toBase(quota)

            if (value > (highest.get(key)?.value ?? 0)) highest.set(key, { quota, value })
        }

        return [...highest.values()].map(item => item.quota)
    }

    private shared (quotas: SpendingQuota[], person: Person): SpendingQuota[] {
        return quotas.filter(quota => quota.mode === QuotaMode.SHARED && (
            quota.target.type === QuotaTargetType.EVERYONE
            || (quota.target.type === QuotaTargetType.ORGANIZATION && quota.target.id === person.organizationId)
            || (quota.target.type === QuotaTargetType.GROUP && person.groupIds.includes(quota.target.id!))
        ))
    }
}
