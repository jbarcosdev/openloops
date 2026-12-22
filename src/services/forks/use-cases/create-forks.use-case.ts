import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { ObjectId, Scope } from 'nanosaas/db'
import { Fork, ForkProps } from '../entities'
import { ForkRepository } from '../repositories'
import { ChatRepository } from '@services/chats/repositories'
import { DEFAULT_MAX_FORKS_PER_GROUP, DEFAULT_MAX_FORKS_PER_PARENT, MAX_FORK_KEY_CHARS, MAX_FORK_MESSAGE_CHARS, MAX_GROUP_MESSAGE_CHARS } from '../utils/settings'

export interface ForkItem {
    key: string
    message: string
    fileId?: string
}

export interface Params extends BaseUseCaseParams {
    parentChatId: string
    organizationId?: string
    items: ForkItem[]
    depth?: number
    approvedTools?: string[]
    maxPerGroup?: number
    maxPerParent?: number
}

export interface Output {
    groupId: string
    created: ForkProps[]
    skipped: string[]
}

export class CreateForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository(), private readonly chatRepository = new ChatRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { parentChatId, organizationId, items, depth, approvedTools, actor } = params
        const maxPerGroup = params.maxPerGroup ?? DEFAULT_MAX_FORKS_PER_GROUP

        if (!actor) this.throwError403()
        if (!parentChatId) throw new Error('parentChatId is required to create forks')
        if (!Array.isArray(items) || !items.length) throw new Error('items needs at least one element')
        if (items.length > maxPerGroup) throw new Error(`A group can have up to ${maxPerGroup} forks`)

        const keys = new Set<string>()
        let totalChars = 0

        for (const item of items) {
            const key = typeof item?.key === 'string' ? item.key.trim() : ''

            if (!key || key.length > MAX_FORK_KEY_CHARS) throw new Error(`Every element needs a key of up to ${MAX_FORK_KEY_CHARS} characters`)
            if (typeof item.message !== 'string' || !item.message.trim()) throw new Error(`The element "${key}" needs a message`)
            if (item.message.length > MAX_FORK_MESSAGE_CHARS) throw new Error(`The message of the element "${key}" is longer than ${MAX_FORK_MESSAGE_CHARS} characters`)
            if (keys.has(key)) throw new Error(`The key "${key}" is repeated in the list`)

            keys.add(key)
            totalChars += item.message.length
        }

        if (totalChars > MAX_GROUP_MESSAGE_CHARS) throw new Error(`The messages of a group can have up to ${MAX_GROUP_MESSAGE_CHARS} characters in total: shorten the instruction or start fewer forks`)

        const scope = params.scope ?? Scope.canEdit(actor)

        if (!await this.chatRepository.findById(parentChatId, params.scope ?? Scope.canEdit(actor), { _id: 1 } as any)) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        const existing = new Set(await this.forkRepository.findKeys(parentChatId, [...keys], scope))
        const groupId = new ObjectId()
        const fresh = items.filter(item => !existing.has(item.key.trim()))
        const maxPerParent = params.maxPerParent ?? DEFAULT_MAX_FORKS_PER_PARENT
        const current = Object.values(await this.forkRepository.countByStatus(parentChatId, scope)).reduce((sum, count) => sum + count, 0)

        if (current + fresh.length > maxPerParent) throw new Error(`A conversation can have up to ${maxPerParent} forks and this one has ${current}`)

        await this.forkRepository.createMany(fresh.map(item => Fork.fromJSON({
            parentChatId,
            groupId,
            key: item.key.trim(),
            message: item.message,
            ...(item.fileId ? { fileIds: [item.fileId] } : {}),
            ...(approvedTools?.length ? { approvedTools } : {}),
            depth: depth ?? 1,
            ...(organizationId ? { organizationId: BaseEntity.toObjectId(organizationId) } : {}),
        })), scope)

        const created = fresh.length ? await this.forkRepository.findByParent(parentChatId, { groupId: groupId.toHexString() }, scope) : []

        return { groupId: groupId.toHexString(), created, skipped: [...existing] }
    }
}
