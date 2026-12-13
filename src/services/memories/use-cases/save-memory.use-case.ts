import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { MemoryRepository, MAX_MEMORIES } from '../repositories'
import { Memory, MemoryProps, MemoryType, ReminderStatus } from '../entities'

const MAX_KEY_CHARS = 80
const MAX_CONTENT_CHARS = 500
const DAY = /^\d{4}-\d{2}-\d{2}$/

export const memoryKey = (value: unknown): string => String(value ?? '').trim().toLowerCase().slice(0, MAX_KEY_CHARS)

export interface Params extends BaseUseCaseParams {
    organizationId?: string
    payload: MemoryProps
}

export type Output = MemoryProps

export class SaveMemoryUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly memoryRepository = new MemoryRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { payload, organizationId, actor } = params

        if (!actor) this.throwError403()

        const key = memoryKey(payload?.key)
        if (!key) throw new Error('key is required to save a memory')
        if (payload.type && !Object.values(MemoryType).includes(payload.type)) throw new Error(`type must be one of ${Object.values(MemoryType).join(', ')}`)
        if (payload.status && !Object.values(ReminderStatus).includes(payload.status)) throw new Error(`status must be one of ${Object.values(ReminderStatus).join(', ')}`)
        if (payload.rememberAt && !DAY.test(payload.rememberAt)) throw new Error('rememberAt must be a date as YYYY-MM-DD')

        const scope = params.scope ?? Scope.canEdit(actor)
        const ownerId = BaseEntity.toObjectId(actor?.userId)!
        const organization = organizationId ? BaseEntity.toObjectId(organizationId)! : null

        const saved = await this.memoryRepository.findByOwner(ownerId, organization, scope)
        const active = saved.filter(memory => memory.status !== ReminderStatus.DONE)
        const existing = active.find(memory => memory.key === key) ?? (payload.content ? undefined : saved.find(memory => memory.key === key))
        const content = payload.content?.trim().slice(0, MAX_CONTENT_CHARS) || existing?.content
        const type = payload.type ?? existing?.type

        if (!type || !content) throw new Error('type and content are required to save a new memory')
        if (!existing && active.length >= MAX_MEMORIES) throw new Error(`A user can keep up to ${MAX_MEMORIES} memories`)

        const reminder = type === MemoryType.REMINDER
        const rememberAt = reminder ? payload.rememberAt ?? existing?.rememberAt : undefined

        if (reminder && !rememberAt) throw new Error('A reminder needs rememberAt')

        const moved = reminder && rememberAt !== existing?.rememberAt

        const memory = Memory.fromJSON({
            ...existing,
            ...(organizationId ? { organizationId } : {}),
            type,
            key,
            content,
            rememberAt,
            status: reminder ? payload.status ?? (moved ? ReminderStatus.PENDING : existing?.status ?? ReminderStatus.PENDING) : undefined,
            remindedOn: moved ? '' : payload.remindedOn ?? existing?.remindedOn,
        })

        if (!existing) return (await this.memoryRepository.create(memory, scope)).toJSON()

        const result = await this.memoryRepository.update(memory, scope)
        if (!result) this.throwHttpError({ statusCode: 404, errorMessage: '{{resource_not_found}}' })

        return result!
    }
}
