import { ObjectId, setMongoDBClientProvider } from 'nanosaas/db'
import type { ActorLike } from 'nanosaas/common'
import { ForkStatus, answerForks, countForks, createForks, deleteChatForks, getFork, listForks } from '@services/forks'
import { MAX_FORK_ANSWERS, MAX_FORK_MESSAGE_CHARS, MAX_GROUP_MESSAGE_CHARS } from '@services/forks/utils/settings'
import { Chat } from '@services/chats'
import { ChatRepository } from '@services/chats/repositories'
import { fakeMongo } from '../support/fake-mongo-client'

jest.mock('nanosaas/common', () => ({ ...jest.requireActual('nanosaas/common'), secretManager: { get: (key: string): string => key === 'OPENLOOPS_DB_NAME' ? 'openloops-test' : '' } }))
jest.mock('nanosaas/db', () => jest.requireActual('nanosaas/db'))
setMongoDBClientProvider(() => fakeMongo as any)

const person = (): ActorLike => ({ userId: new ObjectId().toString(), profile: { email: 'tester@example.com' }, isAdmin: () => false } as unknown as ActorLike)

describe('forks', () => {
    const actor = person()
    const parentChatId = new ObjectId().toString()
    const invoices = ['stripe-2026-11', 'shopify-2026-11', 'notion-2026-11'].map(key => ({ key, message: `Register the invoice ${key}` }))

    const forks = () => fakeMongo.collection('forks')
    const setStatus = (id: unknown, status: ForkStatus) => { forks().docs.find(doc => String(doc._id) === String(id))!.status = status }

    beforeEach(() => {
        fakeMongo.reset()
        jest.spyOn(ChatRepository.prototype, 'findById').mockImplementation(async id => ({ _id: new ObjectId(String(id)) }) as any)
    })

    afterEach(() => jest.restoreAllMocks())

    describe('limits against a runaway', () => {
        it('refuses a parent that is not the actor\'s', async () => {
            jest.spyOn(ChatRepository.prototype, 'findById').mockResolvedValue(null)

            await expect(createForks({ parentChatId, items: invoices, actor })).rejects.toMatchObject({ statusCode: 404 })
            expect(forks().docs).toHaveLength(0)
        })

        it('stops a conversation that starts groups without end', async () => {
            await createForks({ parentChatId, items: invoices, maxPerParent: 4, actor })

            await expect(createForks({ parentChatId, items: [{ key: 'a', message: 'a' }, { key: 'b', message: 'b' }], maxPerParent: 4, actor })).rejects.toThrow('up to 4 forks')
            expect(forks().docs).toHaveLength(3)
            expect((await createForks({ parentChatId, items: [{ key: 'a', message: 'a' }], maxPerParent: 4, actor })).created).toHaveLength(1)
        })

        it('does not count again the elements that already have a fork', async () => {
            await createForks({ parentChatId, items: invoices, maxPerParent: 3, actor })

            expect((await createForks({ parentChatId, items: invoices, maxPerParent: 3, actor })).skipped).toHaveLength(3)
        })

        it('refuses a message that is too long and a group that is too big', async () => {
            await expect(createForks({ parentChatId, items: [{ key: 'a', message: 'x'.repeat(MAX_FORK_MESSAGE_CHARS + 1) }], actor })).rejects.toThrow('longer than')

            const big = 'x'.repeat(MAX_FORK_MESSAGE_CHARS)
            const items = Array.from({ length: Math.ceil(MAX_GROUP_MESSAGE_CHARS / MAX_FORK_MESSAGE_CHARS) + 1 }, (_, index) => ({ key: `k${index}`, message: big }))

            await expect(createForks({ parentChatId, items, actor })).rejects.toThrow('in total')
            expect(forks().docs).toHaveLength(0)
        })

        it('fails a fork that keeps asking after the answers allowed', async () => {
            const { created } = await createForks({ parentChatId, items: [{ key: 'a', message: 'a' }], actor })
            const id = String(created[0]._id)

            for (let round = 0; round < MAX_FORK_ANSWERS; round++) {
                setStatus(id, ForkStatus.AWAITING_PARENT)
                expect(await answerForks({ parentChatId, forkIds: [id], message: 'blue', actor })).toMatchObject({ answered: 1, failed: [] })
            }

            setStatus(id, ForkStatus.AWAITING_PARENT)

            expect(await answerForks({ parentChatId, forkIds: [id], message: 'blue', actor })).toMatchObject({ answered: 0, failed: [id] })
            expect(forks().docs[0]).toMatchObject({ status: ForkStatus.FAILED, error: { code: 'FORK_TOO_MANY_QUESTIONS' } })
        })

        it('answers a fork saved before the count of answers existed', async () => {
            const { created } = await createForks({ parentChatId, items: [{ key: 'a', message: 'a' }], actor })
            const id = String(created[0]._id)

            delete forks().docs[0].answers
            setStatus(id, ForkStatus.AWAITING_PARENT)

            expect(await answerForks({ parentChatId, forkIds: [id], message: 'blue', actor })).toMatchObject({ answered: 1 })
            expect(forks().docs[0].answers).toBe(1)
        })

        it('does not answer a fork that does not wait, and refuses a long answer', async () => {
            const { created } = await createForks({ parentChatId, items: [{ key: 'a', message: 'a' }], actor })
            const id = String(created[0]._id)

            expect(await answerForks({ parentChatId, forkIds: [id], message: 'blue', actor })).toMatchObject({ answered: 0, skipped: [id] })
            await expect(answerForks({ parentChatId, forkIds: [id], message: 'x'.repeat(MAX_FORK_MESSAGE_CHARS + 1), actor })).rejects.toThrow('up to')
        })
    })

    describe('createForks', () => {
        it('creates a pending fork for each element, in one group', async () => {
            const { groupId, created, skipped } = await createForks({ parentChatId, items: invoices, actor })

            expect(created).toHaveLength(3)
            expect(skipped).toEqual([])
            expect(created.every(fork => fork.status === ForkStatus.PENDING && fork.attempts === 0 && fork.depth === 1 && String(fork.groupId) === groupId && String(fork.parentChatId) === parentChatId)).toBe(true)
            expect(created.map(fork => fork.key)).toEqual(invoices.map(item => item.key))
        })

        it('skips the elements that already have a fork, so launching again does not repeat them', async () => {
            await createForks({ parentChatId, items: invoices.slice(0, 2), actor })

            const second = await createForks({ parentChatId, items: invoices, actor })

            expect(second.created.map(fork => fork.key)).toEqual(['notion-2026-11'])
            expect([...second.skipped].sort()).toEqual(['shopify-2026-11', 'stripe-2026-11'])
            expect(await listForks({ parentChatId, actor })).toHaveLength(3)
        })

        it('keeps the elements of one parent apart from those of another', async () => {
            await createForks({ parentChatId, items: invoices, actor })

            const other = await createForks({ parentChatId: new ObjectId().toString(), items: invoices, actor })

            expect(other.created).toHaveLength(3)
        })

        it.each([
            ['an empty list', [], 'at least one'],
            ['an element without a key', [{ key: ' ', message: 'x' }], 'key'],
            ['a key that is too long', [{ key: 'k'.repeat(201), message: 'x' }], 'key'],
            ['an element without a message', [{ key: 'a', message: '' }], 'message'],
            ['a repeated key', [{ key: 'a', message: 'x' }, { key: 'a', message: 'y' }], 'repeated'],
        ])('refuses %s', async (_name, items, text) => {
            await expect(createForks({ parentChatId, items: items as any, actor })).rejects.toThrow(text)
        })

        it('refuses a group that is larger than the limit', async () => {
            await expect(createForks({ parentChatId, items: invoices, maxPerGroup: 2, actor })).rejects.toThrow('up to 2')
        })
    })

    describe('reading', () => {
        it('lists by status and by group, and counts every status', async () => {
            const first = await createForks({ parentChatId, items: invoices.slice(0, 2), actor })
            const second = await createForks({ parentChatId, items: invoices.slice(2), actor })

            setStatus(first.created[0]._id, ForkStatus.COMPLETED)
            setStatus(first.created[1]._id, ForkStatus.FAILED)

            expect((await listForks({ parentChatId, status: [ForkStatus.PENDING], actor })).map(fork => fork.key)).toEqual(['notion-2026-11'])
            expect((await listForks({ parentChatId, groupId: second.groupId, actor })).map(fork => fork.key)).toEqual(['notion-2026-11'])
            expect(await countForks({ parentChatId, actor })).toEqual({ pending: 1, running: 0, awaiting_parent: 0, completed: 1, failed: 1, cancelled: 0 })
        })

        it('gets a fork by id', async () => {
            const { created } = await createForks({ parentChatId, items: invoices, actor })

            expect((await getFork({ id: String(created[1]._id), actor }))?.key).toBe('shopify-2026-11')
            expect(await getFork({ id: new ObjectId().toString(), actor })).toBeNull()
        })
    })

    describe('deleteChatForks', () => {
        it('deletes the forks and the chats of a parent without touching the rest, and frees their keys', async () => {
            const other = new ObjectId().toString()
            const chats = fakeMongo.collection('chats')
            await chats.insertOne({ parentChatId: new ObjectId(parentChatId), title: 'a' })
            await chats.insertOne({ parentChatId: new ObjectId(other), title: 'b' })
            await createForks({ parentChatId, items: invoices, actor })
            await createForks({ parentChatId: other, items: invoices, actor })

            expect(await deleteChatForks({ parentChatId })).toEqual({ forks: 3, chats: 1 })

            expect(await listForks({ parentChatId, actor })).toEqual([])
            expect(await listForks({ parentChatId: other, actor })).toHaveLength(3)
            expect(chats.docs.filter(doc => doc.deletedAt).map(doc => doc.title)).toEqual(['a'])
            expect(forks().docs.filter(doc => doc.deletedAt).every(doc => doc.key === undefined)).toBe(true)
            expect((await createForks({ parentChatId, items: invoices, actor })).created).toHaveLength(3)
        })
    })

    describe('the chat of a fork', () => {
        it('keeps the parent chat and gives it back as an id', () => {
            const child = Chat.withDefaults('agi', undefined, parentChatId)

            expect(String(child.parentChatId)).toBe(parentChatId)
            expect(String(Chat.fromJSON(child.toJSON()).parentChatId)).toBe(parentChatId)
            expect(Chat.withDefaults('agi').parentChatId).toBeUndefined()
        })
    })
})
