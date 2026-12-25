import { QuotaResource } from '../entities'
import { ResourceDefinition } from './resource'
import { spending } from './spending.resource'
import { storage } from './storage.resource'

export * from './resource'
export { SPENDING_QUOTA_REACHED } from './spending.resource'
export { STORAGE_QUOTA_REACHED } from './storage.resource'

export const RESOURCES: Record<QuotaResource, ResourceDefinition> = {
    [QuotaResource.SPENDING]: spending,
    [QuotaResource.STORAGE]: storage,
}
