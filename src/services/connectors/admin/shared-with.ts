import { Scope } from 'nanosaas/db'
import { listManagedOrganizations } from 'nanosaas/organizations'
import { ConnectorAuth, ConnectorProps, isManagedByApplication } from '../entities'

export const NEEDS_RECIPIENTS = 'A connector of a tenant that has organizations must be shared with an organization, a group or a person'

export async function leavesConnectorOpen (connector: ConnectorProps): Promise<boolean> {
    if (connector.sharedWith?.length || connector.auth === ConnectorAuth.USER_SESSION || isManagedByApplication(connector)) return false

    return (await listManagedOrganizations({ scope: Scope.system('Know if the tenant has organizations before a connector is left open') })).length > 0
}
