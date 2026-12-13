import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { MemoryRepository } from '../repositories'
import { memoryKey } from './save-memory.use-case'

export interface Params extends BaseUseCaseParams {
    organizationId?: string
    key: string
}

export type Output = { deletedCount: number }

export class DeleteMemoryUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly memoryRepository = new MemoryRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { organizationId, actor } = params
        const key = memoryKey(params.key)

        if (!key) throw new Error('key is required to delete a memory')
        if (!actor) this.throwError403()

        const scope = params.scope ?? Scope.canManage(actor)
        const memories = await this.memoryRepository.findByOwner(
            BaseEntity.toObjectId(actor?.userId)!,
            organizationId ? BaseEntity.toObjectId(organizationId)! : null,
            scope,
        )
        let deletedCount = 0

        for (const memory of memories.filter(candidate => candidate.key === key)) {
            deletedCount += await this.memoryRepository.deleteById(memory._id!.toString(), scope)
        }

        return { deletedCount }
    }
}
