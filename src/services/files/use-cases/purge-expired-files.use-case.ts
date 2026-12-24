import { BaseUseCase, BaseUseCaseParams, reportError } from 'nanosaas/common'
import { Scope } from 'nanosaas/db'
import { StoredFileRepository } from '../repositories'
import { FilesConfig, resolveFilesConfig, thumbnailKeyFor } from '../utils/settings'

// One delete request per file: a batch this size is short enough to end inside the time limit of a Lambda, and the next run takes the rest
const DEFAULT_LIMIT = 500

export interface Params extends BaseUseCaseParams {
    files: FilesConfig
    limit?: number
}

export interface Output {
    purged: number
    failed: number
}

export class PurgeExpiredFilesUseCase extends BaseUseCase<Params, Output> {
    constructor (private readonly storedFileRepository = new StoredFileRepository()) {
        super()
    }

    async execute (params: Params): Promise<Output> {
        const { limit = DEFAULT_LIMIT } = params
        const { storage, pendingMinutes } = resolveFilesConfig(params.files)
        const scope = params.scope ?? Scope.system('Remove the files that passed their retention and the uploads that were never completed')

        const now = new Date()
        const pendingBefore = new Date(now.getTime() - pendingMinutes * 60 * 1000)
        const files = await this.storedFileRepository.findPurgeable(now, pendingBefore, limit, scope)

        const output: Output = { purged: 0, failed: 0 }

        for (const file of files) {
            try {
                await storage.delete(thumbnailKeyFor(file.storageKey!))
                await storage.delete(file.storageKey!)
                await this.storedFileRepository.softDeleteById(String(file._id), scope)
                output.purged++
            } catch (error) {
                output.failed++
                await reportError(error as Error, { source: 'openloops', stage: 'files_purge', fileId: String(file._id) })
            }
        }

        return output
    }
}
