import { CreateForksUseCase, Params as CParams, Output as COutput } from './use-cases/create-forks.use-case'
import { GetForkUseCase, Params as GParams, Output as GOutput } from './use-cases/get-fork.use-case'
import { ListForksUseCase, Params as LParams, Output as LOutput } from './use-cases/list-forks.use-case'
import { AnswerForksUseCase, Params as AParams, Output as AOutput } from './use-cases/answer-forks.use-case'
import { CancelForksUseCase, Params as XParams, Output as XOutput } from './use-cases/cancel-forks.use-case'
import { DeleteChatForksUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-chat-forks.use-case'
import { CountForksUseCase, Params as NParams, Output as NOutput } from './use-cases/count-forks.use-case'

export async function createForks (props: CParams): Promise<COutput> {
    return new CreateForksUseCase().execute(props)
}

export async function getFork (props: GParams): Promise<GOutput> {
    return new GetForkUseCase().execute(props)
}

export async function listForks (props: LParams): Promise<LOutput> {
    return new ListForksUseCase().execute(props)
}

export async function countForks (props: NParams): Promise<NOutput> {
    return new CountForksUseCase().execute(props)
}

export async function deleteChatForks (props: DParams): Promise<DOutput> {
    return new DeleteChatForksUseCase().execute(props)
}

export async function answerForks (props: AParams): Promise<AOutput> {
    return new AnswerForksUseCase().execute(props)
}

export async function cancelForks (props: XParams): Promise<XOutput> {
    return new CancelForksUseCase().execute(props)
}
