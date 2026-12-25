import { StoredFileRepository } from '@services/files/repositories'
import { ResourceDefinition } from './resource'

export const STORAGE_QUOTA_REACHED = 'STORAGE_QUOTA_REACHED'

// Bytes kept in files. It has no window: deleting a file or letting it expire frees its space
export const storage: ResourceDefinition = {
    windowed: false,
    currency: false,
    code: STORAGE_QUOTA_REACHED,
    userMessage: limit => limit ? 'There is not enough space for the file.' : 'Files are not allowed.',
    rateOf: async () => 1,
    used: async (counted, { now }) => new StoredFileRepository().totalSize(counted, now),
}
