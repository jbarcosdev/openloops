import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import { listGroupMembers, listGroupsOfUser } from 'nanosaas/groups'
import { getUserById } from 'nanosaas/users'
import { migrateQuotas } from '../../src/db/migrations/quotas'
import { GetExchangeRateUseCase } from '@services/exchange-rates/use-cases/get-exchange-rate.use-case'
import { CreateQuotaUseCase } from '@services/quotas/admin/use-cases/create-quota.use-case'
import { DeleteQuotaUseCase } from '@services/quotas/admin/use-cases/delete-quota.use-case'
import { UpdateQuotaUseCase } from '@services/quotas/admin/use-cases/update-quota.use-case'
import { QuotaMode, QuotaResource, QuotaTargetType, QuotaWindowType } from '@services/quotas/entities'
import { QuotaError } from '@services/quotas/quota-error'
import { SpendFilter, SpendRepository } from '@services/quotas/repositories/spend.repository'
import { CheckQuotasUseCase } from '@services/quotas/use-cases/check-quotas.use-case'
import { GetQuotaStatusesUseCase } from '@services/quotas/use-cases/get-quota-statuses.use-case'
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

const { SPENDING, STORAGE } = QuotaResource

const money = (amount: number, type = QuotaWindowType.MONTH, extra: Record<string, any> = {}) => ({ resource: SPENDING, amount, currency: 'USD', window: { type, ...extra } })
const space = (amount: number) => ({ resource: STORAGE, amount })

describe('quotas', () => {
    let spent: (filter: SpendFilter) => number
    let filters: SpendFilter[]

    const quota = (payload: Record<string, any> = {}) => new CreateQuotaUseCase().execute({ actor: admin, payload: { name: 'quota', mode: QuotaMode.PERSON, target: everyone, limits: [money(1)], ...payload } as any })
    const create = async (payload: Record<string, any> = {}) => String((await quota(payload))._id)
    const update = (id: string, payload: Record<string, any>) => new UpdateQuotaUseCase().execute({ actor: admin, id, payload: payload as any })
    const statuses = (params: Record<string, any> = {}) => new GetQuotaStatusesUseCase().execute({ userId, now: NOW, ...params })
    const check = (params: Record<string, any> = {}) => new CheckQuotasUseCase().execute({ userId, now: NOW, resource: SPENDING, ...params })
    const room = (needed: number) => check({ resource: STORAGE, needed })
    const stored = (size: number, extra: Record<string, any> = {}) => fakeMongo.collection('files').docs.push({ _id: new ObjectId(), ownerId: new ObjectId(userId), size, deletedAt: null, ...extra })
    const windows = () => fakeMongo.collection('quota_windows').docs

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
        await quota({ name: 'default' })
        await quota({ name: 'pro', target: plan('pro') })

        expect((await statuses({ plan: 'pro' })).map(item => item.name)).toEqual(['pro'])
        expect((await statuses({ plan: 'platinum' })).map(item => item.name)).toEqual(['default'])
        expect((await statuses()).map(item => item.name)).toEqual(['default'])
    })

    it('prefers the quota of the user, then of the groups with the highest of each window, over the plan', async () => {
        const other = new ObjectId().toHexString()
        await quota({ name: 'plan', target: plan('pro') })
        await quota({ name: 'small', target: { type: QuotaTargetType.GROUP, id: groupId, organizationId }, limits: [money(3), money(9, QuotaWindowType.DAY)] })
        await quota({ name: 'big', target: { type: QuotaTargetType.GROUP, id: other, organizationId }, limits: [money(5), money(2, QuotaWindowType.DAY)] })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }, { _id: other }] as any)

        expect((await statuses({ plan: 'pro', organizationId })).map(item => [item.name, item.limit])).toEqual([['big', 5], ['small', 9]])

        await quota({ name: 'own', target: { type: QuotaTargetType.USER, id: userId } })

        expect((await statuses({ plan: 'pro', organizationId })).map(item => item.name)).toEqual(['own'])
    })

    it('resolves each resource on its own', async () => {
        await quota({ limits: [money(1), space(100)] })
        await quota({ name: 'pro', target: plan('pro'), limits: [money(9)] })

        expect((await statuses({ plan: 'pro' })).map(item => [item.resource, item.limit])).toEqual([[SPENDING, 9], [STORAGE, 100]])
    })

    it('needs room in every limit of the person and in every shared one', async () => {
        await quota({ name: 'own', limits: [money(5, QuotaWindowType.WEEK), money(1, QuotaWindowType.DAY)] })
        await quota({ name: 'company', mode: QuotaMode.SHARED, target: { type: QuotaTargetType.ORGANIZATION, id: organizationId }, limits: [money(100)] })
        spent = filter => filter.organizationId ? 100 : 0.5

        await expect(check({ organizationId })).rejects.toMatchObject({ code: 'SPENDING_QUOTA_REACHED', status: { name: 'company', exhausted: true, percentage: 100 } })
        expect((await check()).map(item => item.name)).toEqual(['own', 'own'])
    })

    it('measures calendar windows in the time zone of the person and shared ones in UTC', async () => {
        await quota({ limits: [money(1, QuotaWindowType.DAY)] })
        await quota({ mode: QuotaMode.SHARED, limits: [money(1, QuotaWindowType.DAY)] })

        const [own, shared] = await statuses()

        expect(own.resetsAt).toEqual(new Date('2026-12-04T05:00:00Z'))
        expect(shared.resetsAt).toEqual(new Date('2026-12-04T00:00:00Z'))
        expect(startOfDayIn('2026-03-29', 'Europe/Madrid')).toEqual(new Date('2026-03-28T23:00:00Z'))
    })

    it('converts an amount in another currency to dollars and back', async () => {
        await quota({ limits: [{ ...money(10000), currency: 'cop' }] })
        spent = () => 1

        const [status] = await statuses()

        expect(status).toMatchObject({ currency: 'COP', limit: 10000, used: 4000, percentage: 40, exhausted: false })
    })

    it('keeps the start of every window of a person in one document', async () => {
        await quota({ limits: [money(1, QuotaWindowType.HOURS, { hours: 5 }), money(9, QuotaWindowType.ONCE)] })

        expect((await statuses())[0].resetsAt).toBeUndefined()
        expect(windows()).toHaveLength(0)

        await check()

        expect(windows()).toHaveLength(1)
        expect((await statuses())[0].resetsAt).toEqual(new Date(NOW.getTime() + 5 * MS_PER_HOUR))

        const later = new Date(NOW.getTime() + 6 * MS_PER_HOUR)
        await check({ now: later })

        expect((await statuses({ now: later }))[0].resetsAt).toEqual(new Date(later.getTime() + 5 * MS_PER_HOUR))
        expect(windows()).toHaveLength(1)
    })

    it('never renews a one time limit and expires it when it has days', async () => {
        await quota({ limits: [money(0.1, QuotaWindowType.ONCE, { expiresInDays: 14 })] })
        await check()
        spent = () => 0.1

        await expect(check({ now: new Date(NOW.getTime() + 40 * 24 * MS_PER_HOUR) })).rejects.toBeInstanceOf(QuotaError)
        spent = () => 0

        expect((await statuses({ now: new Date(NOW.getTime() + 15 * 24 * MS_PER_HOUR) }))[0]).toMatchObject({ expired: true, exhausted: true, percentage: 100 })
    })

    it('does not start a window when another limit blocks the run', async () => {
        await quota({ limits: [money(1, QuotaWindowType.ONCE), money(1, QuotaWindowType.DAY)] })
        spent = () => 5

        await expect(check()).rejects.toBeInstanceOf(QuotaError)
        expect(windows()).toHaveLength(0)
    })

    it('adds up the members of a group only inside its organization', async () => {
        const member = new ObjectId().toHexString()
        await quota({ mode: QuotaMode.SHARED, target: { type: QuotaTargetType.GROUP, id: groupId, organizationId } })
        jest.mocked(listGroupsOfUser).mockResolvedValue([{ _id: groupId }] as any)
        jest.mocked(listGroupMembers).mockResolvedValue([{ userId }, { userId: member }] as any)

        await statuses({ organizationId })

        expect(filters[0]).toMatchObject({ organizationId, userIds: [userId, member] })
    })

    it('counts the files that are still alive against the storage', async () => {
        await quota({ limits: [space(100)] })
        stored(60)
        stored(50, { deletedAt: NOW })
        stored(50, { expiresAt: new Date(NOW.getTime() - 1) })
        stored(50, { ownerId: new ObjectId() })

        expect((await statuses())[0]).toMatchObject({ resource: STORAGE, used: 60, percentage: 60, exhausted: false })
        await expect(room(40)).resolves.toHaveLength(1)
        await expect(room(41)).rejects.toMatchObject({ code: 'STORAGE_QUOTA_REACHED', statusCode: 402 })
        expect(await check()).toEqual([])
    })

    it('does not allow files with a limit of zero, not even one already stored', async () => {
        await quota({ limits: [space(0)] })

        await expect(room(0)).rejects.toMatchObject({ userMessage: 'Files are not allowed.', status: { percentage: 100 } })
    })

    it('starts again only the windows that changed', async () => {
        const hours = money(1, QuotaWindowType.HOURS, { hours: 1 })
        const id = await create({ limits: [money(1, QuotaWindowType.ONCE), hours] })
        await check()
        await update(id, { limits: [money(3, QuotaWindowType.ONCE), hours] })

        expect(Object.keys(windows()[0].starts)).toEqual(['spending:once', 'spending:hours:1'])

        await update(id, { limits: [money(3, QuotaWindowType.ONCE, { expiresInDays: 5 }), hours] })

        expect(Object.keys(windows()[0].starts)).toEqual(['spending:hours:1'])

        await new DeleteQuotaUseCase().execute({ actor: admin, id })

        expect(await statuses()).toEqual([])
    })

    it('keeps one quota for the same people', async () => {
        await quota({ target: plan('pro') })
        const free = await create({ target: plan('free') })

        await expect(quota({ target: plan('pro') })).rejects.toMatchObject({ statusCode: 409 })
        await expect(update(free, { target: plan('pro') })).rejects.toMatchObject({ statusCode: 409 })
    })

    it.each([
        ['no limits', { limits: [] }],
        ['a negative amount', { limits: [money(-1)] }],
        ['a part of a byte', { limits: [space(1.5)] }],
        ['two limits for one window', { limits: [money(1), money(2)] }],
        ['hours without a number', { limits: [money(1, QuotaWindowType.HOURS)] }],
        ['an unknown resource', { limits: [{ resource: 'requests', amount: 1 }] }],
        ['a shared plan', { mode: QuotaMode.SHARED, target: { type: QuotaTargetType.PLAN, id: 'pro' } }],
        ['a group without its organization', { target: { type: QuotaTargetType.GROUP, id: '0123456789abcdef01234567' } }],
    ])('refuses a quota with %s', async (_name, payload) => {
        await expect(quota(payload)).rejects.toMatchObject({ statusCode: 400 })
    })
})
