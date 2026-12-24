import { ConnectorAuth, ConnectorProps, isManagedByApplication } from './entities'
import { ConnectorRepository, ConnectorVisibility } from './repositories'

export type { ConnectorVisibility }

export interface StoredConnector {
    id: string
    name: string
    description?: string
    url: string
    headers?: Record<string, string>
    auth: ConnectorAuth
    service?: string
    managed?: true
    trust?: ConnectorProps['trust']
    approvedHash?: string | null
}

const toStored = (item: ConnectorProps): StoredConnector[] => item.name && item.url ? [{
    id: String(item._id),
    name: item.name,
    ...(item.description ? { description: item.description } : {}),
    url: item.url,
    ...(item.headers ? { headers: item.headers } : {}),
    auth: item.auth ?? ConnectorAuth.NONE,
    ...(item.service ? { service: item.service } : {}),
    ...(isManagedByApplication(item) ? { managed: true as const } : {}),
    ...(item.trust && item.auth !== ConnectorAuth.USER_SESSION && !isManagedByApplication(item) ? { trust: item.trust, approvedHash: item.approvedHash ?? null } : {}),
}] : []

export async function listVisibleConnectors (visibility: ConnectorVisibility): Promise<StoredConnector[]> {
    return (await new ConnectorRepository().findVisible(visibility)).flatMap(toStored)
}

export async function findVisibleConnector (id: string, visibility: ConnectorVisibility): Promise<StoredConnector | null> {
    const item = await new ConnectorRepository().findVisibleById(id, visibility)

    return item ? (toStored(item)[0] ?? null) : null
}
