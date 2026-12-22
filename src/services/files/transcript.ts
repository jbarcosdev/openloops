import { ActorLike } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileRepository } from './repositories'
import type { StoredFileTranscript } from './entities'

export async function setFileTranscript (params: { id: string, transcript: StoredFileTranscript, actor: ActorLike }): Promise<void> {
    await new StoredFileRepository().setTranscript(params.id, params.transcript, Scope.canEdit(params.actor))
}
