import { CreateChatUseCase, Params as CParams, Output as COutput } from './use-cases/create-chat.use-case'
import { UpdateChatUseCase, Params as UParams, Output as UOutput } from './use-cases/update-chat.use-case'
import { GetChatByIdUseCase, Params as GParams, Output as GOutput } from './use-cases/get-chat-by-id.use-case'
import { ListChatsByUserUseCase, Params as LParams, Output as LOutput } from './use-cases/list-chats-by-user.use-case'
import { SetChatOrganizationUseCase, Params as OParams, Output as OOutput } from './use-cases/set-chat-organization.use-case'
import { GetChatChangesUseCase, Params as HParams, Output as HOutput } from './use-cases/get-chat-changes.use-case'
import { ClaimChatRunUseCase, Params as KParams, Output as KOutput } from './use-cases/claim-chat-run.use-case'
import { RenewChatRunUseCase } from './use-cases/renew-chat-run.use-case'
import { ReleaseChatRunUseCase, Params as RParams } from './use-cases/release-chat-run.use-case'
import { DeleteChatUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-chat.use-case'

export async function createChat (props: CParams): Promise<COutput> {
    const createChatUseCase = new CreateChatUseCase()
    return createChatUseCase.execute(props)
}

export async function updateChat (props: UParams): Promise<UOutput> {
    const updateChatUseCase = new UpdateChatUseCase()
    return updateChatUseCase.execute(props)
}

export async function getChatById (props: GParams): Promise<GOutput> {
    const getChatByIdUseCase = new GetChatByIdUseCase()
    return getChatByIdUseCase.execute(props)
}

export async function listChatsByUser (props: LParams): Promise<LOutput> {
    const listChatsByUserUseCase = new ListChatsByUserUseCase()
    return listChatsByUserUseCase.execute(props)
}

export async function deleteChat (props: DParams): Promise<DOutput> {
    const deleteChatUseCase = new DeleteChatUseCase()
    return deleteChatUseCase.execute(props)
}

export async function setChatOrganization (props: OParams): Promise<OOutput> {
    const setChatOrganizationUseCase = new SetChatOrganizationUseCase()
    return setChatOrganizationUseCase.execute(props)
}

export async function claimChatRun (props: KParams): Promise<KOutput> {
    return new ClaimChatRunUseCase().execute(props)
}

export async function renewChatRun (props: KParams): Promise<KOutput> {
    return new RenewChatRunUseCase().execute(props)
}

export async function releaseChatRun (props: RParams): Promise<void> {
    return new ReleaseChatRunUseCase().execute(props)
}

export async function getChatChanges (props: HParams): Promise<HOutput> {
    return new GetChatChangesUseCase().execute(props)
}
