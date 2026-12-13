import { SaveMemoryUseCase, Params as SParams, Output as SOutput } from './use-cases/save-memory.use-case'
import { ListMemoriesUseCase, Params as LParams, Output as LOutput } from './use-cases/list-memories.use-case'
import { DeleteMemoryUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-memory.use-case'

export async function saveMemory (props: SParams): Promise<SOutput> {
    const saveMemoryUseCase = new SaveMemoryUseCase()
    return saveMemoryUseCase.execute(props)
}

export async function listMemories (props: LParams): Promise<LOutput> {
    const listMemoriesUseCase = new ListMemoriesUseCase()
    return listMemoriesUseCase.execute(props)
}

export async function deleteMemory (props: DParams): Promise<DOutput> {
    const deleteMemoryUseCase = new DeleteMemoryUseCase()
    return deleteMemoryUseCase.execute(props)
}
