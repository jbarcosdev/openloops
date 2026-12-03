import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { listGroupMembers, listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { GetExchangeRateUseCase } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { CreateSpendingQuotaUseCase } from '@services/quotas/admin/use-cases/create-spending-quota.use-case'
import { DeleteSpendingQuotaUseCase } from '@services/quotas/admin/use-cases/delete-spending-quota.use-case'
import { UpdateSpendingQuotaUseCase } from '@services/quotas/admin/use-cases/update-spending-quota.use-case'
import { QuotaMode, QuotaTargetType, QuotaWindowType } from '@services/quotas/entities'
import { SpendFilter, SpendRepository } from '@services/quotas/repositories'
import { SpendingQuotaError } from '@services/quotas/spending-quota-error'
import { CheckSpendingQuotasUseCase } from '@services/quotas/use-cases/check-spending-quotas.use-case'
import { GetSpendingQuotaStatusesUseCase } from '@services/quotas/use-cases/get-spending-quota-statuses.use-case'
import { MS_PER_HOUR, startOfDayIn } from '@services/quotas/utils/window-range'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)
jest.mock('nanosaas/groups', () => ({ listGroupsOfUser: jest.fn(async () => []), listGroupMembers: jest.fn(async () => []) }))
jest.mock('nanosaas/users', () => ({ getUserById: jest.fn(async () => ({ preferences: { timezone: { ianaIdentifier: 'America/Bogota' } } })) }))

const admin: any = { userId: new ObjectId().toHexString(), isAdmin: () => true }
const userId = new ObjectId().toHexString()
const organizationId = new ObjectId().toHexString()
const groupId = new ObjectId().toHexString()
const NOW = new Date('2026-12-03T15:00:00Z')

const everyone = { type: QuotaTargetType.EVERYONE }
const plan = (id: string) => ({ type: QuotaTargetType.PLAN, id })
const monthly = { type: QuotaWindowType.MONTH }

describe('spending quotas', () => {
    let spent: (filter: SpendFilter) => number
    let filters: SpendFilter[]

    const create = async (payload: Record<string, any>) => String((await new CreateSpendingQuotaUseCase().execute({ actor: admin, payload: { name: 'quota', mode: QuotaMode.PERSON, target: everyone, amount: 1, currency: 'USD', window: monthly, ...payload } as any }))._id)
    const statuses = (params: Record<string, any> = {}) => new GetSpendingQuotaStatusesUseCase().execute({ userId, now: NOW, ...params })
    const check = (params: Record<string, any> = {}) => new CheckSpendingQuotasUseCase().execute({ userId, now: NOW, ...params })

    beforeEach(() => {
        fakeMongo.reset()
        spent = () => 0
        filters = []
        jest.spyOn(SpendRepository.prototype, 'total').mockImplementation(async filter => {
            filters.push(filter)
            return spent(filter)
        })
        jest.spyOn(GetExchangeRateUseCase.prototype, 'execute').mockImplementation(async () => ({ rate: 4000, fetchedAt: NOW }))
        jest.mocked(listGroupsOfUser).mockResolvedValue([])
        jest.mocked(listGroupMembers).mockResolvedValue([])
        jest.mocked(getUserById).mockClear()
    })

    afterEach(() => jest.restoreAllMocks())

    it('does nothing when there are no quotas', async () => {
        expect(await check()).toEqual([])
        expect(getUserById).not.toHaveBeenCalled()
    })

    it('applies the plan of the person and falls back to everyone for an unknown plan', async () => {
        await create({ name: 'default', amount: 0.1 })
        await create({ name: 'pro', target: plan('pro'), amount: 2 })

        expect((await statuses({ plan: 'pro' })).map(item => item.name)).toEqual(['pro'])
        expect((await statuses({ plan: 'platinum' })).map(item => item.name)).toEqual(['default'])
        expect((await statuses()).map(item => item.name)).toEqual(['default'])
    })

    it('prefers the quotas of the user, then of the groups, over the ones of the plan', async () => {
        await create({ name: 'plan', target: plan('pro') })
        await create({ name: 'small group', target: { type: QuotaTargetType.GROUP, id: groupId, organizationId }, amount: 3 })
        const other = new ObjectId().toHexString()
        await create({ name: 'big group', target: { type: QuotaTargetType.GROUP, id: other, organizationId }, amount: 5 })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }, { _id: other }] as any)

        expect((await statuses({ plan: 'pro', organizationId })).map(item => item.name)).toEqual(['big group'])

        await create({ name: 'own', target: { type: QuotaTargetType.USER, id: userId } })

        expect((await statuses({ plan: 'pro', organizationId })).map(item => item.name)).toEqual(['own'])
    })

    it('needs room in every quota of the person and in every shared one', async () => {
        await create({ name: 'weekly', amount: 5, window: { type: QuotaWindowType.WEEK } })
        await create({ name: 'daily', amount: 1, window: { type: QuotaWindowType.DAY } })
        await create({ name: 'company', mode: QuotaMode.SHARED, target: { type: QuotaTargetType.ORGANIZATION, id: organizationId }, amount: 100 })
        spent = filter => filter.organizationId ? 100 : 0.5

        await expect(check({ organizationId })).rejects.toMatchObject({ status: { name: 'company', exhausted: true, percentage: 100 } })
        expect((await check()).map(item => item.name)).toEqual(['weekly', 'daily'])
    })

    it('measures calendar windows in the time zone of the person and shared ones in UTC', async () => {
        await create({ window: { type: QuotaWindowType.DAY } })
        await create({ mode: QuotaMode.SHARED, window: { type: QuotaWindowType.DAY } })

        const [own, shared] = await statuses()

        expect(own.resetsAt).toEqual(new Date('2026-12-04T05:00:00Z'))
        expect(shared.resetsAt).toEqual(new Date('2026-12-04T00:00:00Z'))
        expect(startOfDayIn('2026-03-29', 'Europe/Madrid')).toEqual(new Date('2026-03-28T23:00:00Z'))
    })

    it('converts an amount in another currency to dollars and back', async () => {
        await create({ amount: 10000, currency: 'cop' })
        spent = () => 1

        const [status] = await statuses()

        expect(status).toMatchObject({ currency: 'COP', limit: 10000, limitUsd: 2.5, usedUsd: 1, used: 4000, percentage: 40, exhausted: false })
    })

    it('starts a window of hours with the first run and a new one when it ends', async () => {
        await create({ window: { type: QuotaWindowType.HOURS, hours: 5 } })

        expect((await statuses())[0].resetsAt).toBeUndefined()
        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(0)

        await check()

        expect((await statuses())[0].resetsAt).toEqual(new Date(NOW.getTime() + 5 * MS_PER_HOUR))

        const later = new Date(NOW.getTime() + 6 * MS_PER_HOUR)
        await check({ now: later })

        expect((await statuses({ now: later }))[0].resetsAt).toEqual(new Date(later.getTime() + 5 * MS_PER_HOUR))
        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(1)
    })

    it('never renews a one time quota and expires it when it has days', async () => {
        await create({ amount: 0.1, window: { type: QuotaWindowType.ONCE, expiresInDays: 14 } })
        await check()
        spent = () => 0.1

        await expect(check({ now: new Date(NOW.getTime() + 40 * 24 * MS_PER_HOUR) })).rejects.toBeInstanceOf(SpendingQuotaError)
        spent = () => 0

        expect((await statuses({ now: new Date(NOW.getTime() + 15 * 24 * MS_PER_HOUR) }))[0]).toMatchObject({ expired: true, exhausted: true, percentage: 100 })
    })

    it('does not start a window when another quota blocks the run', async () => {
        await create({ name: 'trial', window: { type: QuotaWindowType.ONCE, expiresInDays: 14 } })
        await create({ name: 'day', window: { type: QuotaWindowType.DAY } })
        spent = () => 5

        await expect(check()).rejects.toBeInstanceOf(SpendingQuotaError)
        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(0)
    })

    it('adds up the members of a group only inside its organization', async () => {
        const member = new ObjectId().toHexString()
        await create({ mode: QuotaMode.SHARED, target: { type: QuotaTargetType.GROUP, id: groupId, organizationId } })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }] as any)
        jest.mocked(listGroupMembers).mockResolvedValue([{ userId }, { userId: member }] as any)

        await statuses({ organizationId })

        expect(filters[0]).toMatchObject({ organizationId, userIds: [userId, member] })
    })

    it('restarts the windows when the window changes and forgets them with the quota', async () => {
        const id = await create({ window: { type: QuotaWindowType.ONCE } })
        await check()
        await new UpdateSpendingQuotaUseCase().execute({ actor: admin, id, payload: { amount: 3 } as any })

        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(1)

        await new UpdateSpendingQuotaUseCase().execute({ actor: admin, id, payload: { window: { type: QuotaWindowType.HOURS, hours: 1 } } as any })

        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(0)

        await check()
        await new DeleteSpendingQuotaUseCase().execute({ actor: admin, id })

        expect(fakeMongo.collection('quota_windows').docs).toHaveLength(0)
        expect(await statuses()).toEqual([])
    })

    it('refuses a quota that makes no sense', async () => {
        await expect(create({ amount: 0 })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ mode: QuotaMode.SHARED, target: plan('pro') })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ window: { type: QuotaWindowType.HOURS } })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ target: { type: QuotaTargetType.GROUP, id: groupId } })).rejects.toMatchObject({ statusCode: 400 })
    })
})
