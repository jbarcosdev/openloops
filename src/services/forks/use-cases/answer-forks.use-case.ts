import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ForkRepository } from '../repositories'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
    forkIds: string[]
    message: string
}

export interface Output {
    answered: number
    skipped: string[]
}

export class AnswerForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { parentChatId, forkIds, message, actor } = params

        if (!actor) this.throwError403()
        if (!message?.trim()) throw new Error('message is required to answer a fork')

        const scope = params.scope ?? Scope.canEdit(actor)
        const skipped: string[] = []
        let answered = 0

        for (const id of forkIds) {
            if (await this.forkRepository.answer(id, parentChatId, message, scope)) answered++
            else skipped.push(id)
        }

        return { answered, skipped }
    }
}
