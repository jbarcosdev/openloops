import { McpVisibility, McpServerRepository } from './repositories'
import { McpCredential, McpServerProps } from './entities'

export type { McpVisibility }

export interface StoredInternalMcp {
    id: string
    name: string
    url: string
    headers?: Record<string, string>
    credential?: McpCredential
    trust?: McpServerProps['trust']
    approvedHash?: string | null
}

const toStored = (item: McpServerProps): StoredInternalMcp[] => item.name && item.url ? [{
    id: String(item._id),
    name: item.name,
    url: item.url,
    ...(item.headers ? { headers: item.headers } : {}),
    ...(item.credential ? { credential: item.credential } : {}),
    ...(item.trust ? { trust: item.trust, approvedHash: item.approvedHash ?? null } : {}),
}] : []

export async function listVisibleInternalMcps (visibility: McpVisibility): Promise<StoredInternalMcp[]> {
    return (await new McpServerRepository().findVisibleInternals(visibility)).flatMap(toStored)
}

export async function findVisibleInternalMcp (id: string, visibility: McpVisibility): Promise<StoredInternalMcp | null> {
    const item = await new McpServerRepository().findVisibleInternalById(id, visibility)

    return item ? (toStored(item)[0] ?? null) : null
}

export async function listActiveInternalMcps (): Promise<Pick<StoredInternalMcp, 'name' | 'url' | 'headers'>[]> {
    const items = await new McpServerRepository().findActiveInternals()

    return items.flatMap(item => item.name && item.url ? [{ name: item.name, url: item.url, ...(item.headers ? { headers: item.headers } : {}) }] : [])
}
