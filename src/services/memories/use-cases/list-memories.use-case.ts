import { BaseUseCase, BaseUseCaseParams, BaseEntity } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { MemoryRepository } from '../repositories'
import { MemoryProps, MemoryType } from '../entities'

export interface Params extends BaseUseCaseParams {
    organizationId?: string
    type?: MemoryType
}

export type Output = MemoryProps[]

export class ListMemoriesUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly memoryRepository = new MemoryRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { organizationId, type, actor } = params

        if (!actor) this.throwError403()

        const memories = await this.memoryRepository.findByOwner(
            BaseEntity.toObjectId(actor?.userId)!,
            organizationId ? BaseEntity.toObjectId(organizationId)! : null,
            params.scope ?? Scope.canView(actor),
        )

        return type ? memories.filter(memory => memory.type === type) : memories
    }
}
