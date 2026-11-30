import { BaseEntity } from 'nanosaas/common'
import { McpCredential } from '../entities'

export interface ManagedScope {
    organizationId?: string | null
    groupIds?: string[]
    credential?: McpCredential | null
}

export interface CleanManagedScope {
    organizationId?: string | null
    groupIds?: string[]
    credential?: McpCredential | null
}

const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined

export function cleanManagedScope (input: ManagedScope, fail: (message: string) => never, current: { organizationId?: unknown } = {}): CleanManagedScope {
    const result: CleanManagedScope = {}

    if (input.organizationId !== undefined) {
        result.organizationId = input.organizationId === null ? null : String(BaseEntity.toObjectId(input.organizationId as string))
    }

    if (input.groupIds !== undefined) {
        if (!Array.isArray(input.groupIds) || input.groupIds.some(id => !text(id))) fail('groupIds must be a list of group ids')

        result.groupIds = [...new Set(input.groupIds.map(id => id.trim()))]
    }

    const organization = result.organizationId === undefined ? current.organizationId : result.organizationId
    if (result.groupIds?.length && !organization) fail('The groups belong to an organization, set organizationId')

    if (input.credential !== undefined) {
        if (input.credential === null) result.credential = null
        else {
            const integrationId = text(input.credential.integrationId)
            const service = text(input.credential.service)

            if (Number(Boolean(integrationId)) + Number(Boolean(service)) !== 1) fail('A credential names an integrationId or a service, not both and not none')

            result.credential = integrationId ? { integrationId } : { service: service! }
        }
    }

    return result
}
