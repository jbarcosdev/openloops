import { QuotaResource } from '../entities'
import { ResourceDefinition } from './resource'
import { spending } from './spending.resource'

export * from './resource'
export { SPENDING_QUOTA_REACHED } from './spending.resource'

export const RESOURCES: Record<QuotaResource, ResourceDefinition> = {
    [QuotaResource.SPENDING]: spending,
}
