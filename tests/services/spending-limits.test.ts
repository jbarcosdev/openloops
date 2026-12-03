import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { listGroupMembers, listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { GetExchangeRateUseCase } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { CreateSpendingLimitUseCase } from '@services/limits/admin/use-cases/create-spending-limit.use-case'
import { DeleteSpendingLimitUseCase } from '@services/limits/admin/use-cases/delete-spending-limit.use-case'
import { UpdateSpendingLimitUseCase } from '@services/limits/admin/use-cases/update-spending-limit.use-case'
import { LimitMode, LimitTargetType, LimitWindowType } from '@services/limits/entities'
import { SpendFilter, SpendRepository } from '@services/limits/repositories'
import { SpendingLimitError } from '@services/limits/spending-limit-error'
import { CheckSpendingLimitsUseCase } from '@services/limits/use-cases/check-spending-limits.use-case'
import { GetSpendingLimitStatusesUseCase } from '@services/limits/use-cases/get-spending-limit-statuses.use-case'
import { MS_PER_HOUR, startOfDayIn } from '@services/limits/utils/window-range'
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

const everyone = { type: LimitTargetType.EVERYONE }
const plan = (id: string) => ({ type: LimitTargetType.PLAN, id })
const monthly = { type: LimitWindowType.MONTH }

describe('spending limits', () => {
    let spent: (filter: SpendFilter) => number
    let filters: SpendFilter[]

    const create = async (payload: Record<string, any>) => String((await new CreateSpendingLimitUseCase().execute({ actor: admin, payload: { name: 'limit', mode: LimitMode.PERSON, target: everyone, amount: 1, currency: 'USD', window: monthly, ...payload } as any }))._id)
    const statuses = (params: Record<string, any> = {}) => new GetSpendingLimitStatusesUseCase().execute({ userId, now: NOW, ...params })
    const check = (params: Record<string, any> = {}) => new CheckSpendingLimitsUseCase().execute({ userId, now: NOW, ...params })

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

    it('does nothing when there are no limits', async () => {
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

    it('prefers the limits of the user, then of the groups, over the ones of the plan', async () => {
        await create({ name: 'plan', target: plan('pro') })
        await create({ name: 'small group', target: { type: LimitTargetType.GROUP, id: groupId, organizationId }, amount: 3 })
        const other = new ObjectId().toHexString()
        await create({ name: 'big group', target: { type: LimitTargetType.GROUP, id: other, organizationId }, amount: 5 })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }, { _id: other }] as any)

        expect((await statuses({ plan: 'pro', organizationId })).map(item => item.name)).toEqual(['big group'])

        await create({ name: 'own', target: { type: LimitTargetType.USER, id: userId } })

        expect((await statuses({ plan: 'pro', organizationId })).map(item => item.name)).toEqual(['own'])
    })

    it('needs room in every limit of the person and in every shared one', async () => {
        await create({ name: 'weekly', amount: 5, window: { type: LimitWindowType.WEEK } })
        await create({ name: 'daily', amount: 1, window: { type: LimitWindowType.DAY } })
        await create({ name: 'company', mode: LimitMode.SHARED, target: { type: LimitTargetType.ORGANIZATION, id: organizationId }, amount: 100 })
        spent = filter => filter.organizationId ? 100 : 0.5

        await expect(check({ organizationId })).rejects.toMatchObject({ status: { name: 'company', exhausted: true, percentage: 100 } })
        expect((await check()).map(item => item.name)).toEqual(['weekly', 'daily'])
    })

    it('measures calendar windows in the time zone of the person and shared ones in UTC', async () => {
        await create({ window: { type: LimitWindowType.DAY } })
        await create({ mode: LimitMode.SHARED, window: { type: LimitWindowType.DAY } })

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
        await create({ window: { type: LimitWindowType.HOURS, hours: 5 } })

        expect((await statuses())[0].resetsAt).toBeUndefined()
        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(0)

        await check()

        expect((await statuses())[0].resetsAt).toEqual(new Date(NOW.getTime() + 5 * MS_PER_HOUR))

        const later = new Date(NOW.getTime() + 6 * MS_PER_HOUR)
        await check({ now: later })

        expect((await statuses({ now: later }))[0].resetsAt).toEqual(new Date(later.getTime() + 5 * MS_PER_HOUR))
        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(1)
    })

    it('never renews a one time limit and expires it when it has days', async () => {
        await create({ amount: 0.1, window: { type: LimitWindowType.ONCE, expiresInDays: 14 } })
        await check()
        spent = () => 0.1

        await expect(check({ now: new Date(NOW.getTime() + 40 * 24 * MS_PER_HOUR) })).rejects.toBeInstanceOf(SpendingLimitError)
        spent = () => 0

        expect((await statuses({ now: new Date(NOW.getTime() + 15 * 24 * MS_PER_HOUR) }))[0]).toMatchObject({ expired: true, exhausted: true, percentage: 100 })
    })

    it('does not start a window when another limit blocks the run', async () => {
        await create({ name: 'trial', window: { type: LimitWindowType.ONCE, expiresInDays: 14 } })
        await create({ name: 'day', window: { type: LimitWindowType.DAY } })
        spent = () => 5

        await expect(check()).rejects.toBeInstanceOf(SpendingLimitError)
        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(0)
    })

    it('adds up the members of a group only inside its organization', async () => {
        const member = new ObjectId().toHexString()
        await create({ mode: LimitMode.SHARED, target: { type: LimitTargetType.GROUP, id: groupId, organizationId } })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }] as any)
        jest.mocked(listGroupMembers).mockResolvedValue([{ userId }, { userId: member }] as any)

        await statuses({ organizationId })

        expect(filters[0]).toMatchObject({ organizationId, userIds: [userId, member] })
    })

    it('restarts the windows when the window changes and forgets them with the limit', async () => {
        const id = await create({ window: { type: LimitWindowType.ONCE } })
        await check()
        await new UpdateSpendingLimitUseCase().execute({ actor: admin, id, payload: { amount: 3 } as any })

        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(1)

        await new UpdateSpendingLimitUseCase().execute({ actor: admin, id, payload: { window: { type: LimitWindowType.HOURS, hours: 1 } } as any })

        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(0)

        await check()
        await new DeleteSpendingLimitUseCase().execute({ actor: admin, id })

        expect(fakeMongo.collection('limit_windows').docs).toHaveLength(0)
        expect(await statuses()).toEqual([])
    })

    it('refuses a limit that makes no sense', async () => {
        await expect(create({ amount: 0 })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ mode: LimitMode.SHARED, target: plan('pro') })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ window: { type: LimitWindowType.HOURS } })).rejects.toMatchObject({ statusCode: 400 })
        await expect(create({ target: { type: LimitTargetType.GROUP, id: groupId } })).rejects.toMatchObject({ statusCode: 400 })
    })
})
