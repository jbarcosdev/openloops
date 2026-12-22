import { BaseUseCase, BaseUseCaseParams } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { ForkRepository } from '../repositories'
import { MAX_FORK_MESSAGE_CHARS } from '../utils/settings'

export interface Params extends BaseUseCaseParams {
    parentChatId: string
    forkIds: string[]
    message: string
}

export interface Output {
    answered: number
    skipped: string[]
    failed: string[]
}

export class AnswerForksUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly forkRepository = new ForkRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { parentChatId, forkIds, message, actor } = params

        if (!actor) this.throwError403()
        if (!message?.trim()) throw new Error('message is required to answer a fork')
        if (message.length > MAX_FORK_MESSAGE_CHARS) throw new Error(`The answer can have up to ${MAX_FORK_MESSAGE_CHARS} characters`)

        const scope = params.scope ?? Scope.canEdit(actor)
        const skipped: string[] = []
        const failed: string[] = []
        let answered = 0

        for (const id of forkIds) {
            const outcome = await this.forkRepository.answer(id, parentChatId, message, scope)

            if (outcome === 'answered') answered++
            else if (outcome === 'failed') failed.push(id)
            else skipped.push(id)
        }

        return { answered, skipped, failed }
    }
}
