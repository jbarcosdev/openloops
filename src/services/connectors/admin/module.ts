import { CreateConnectorUseCase, Params as CParams, Output as COutput } from './use-cases/create-connector.use-case'
import { UpdateConnectorUseCase, Params as UParams, Output as UOutput } from './use-cases/update-connector.use-case'
import { GetConnectorByIdUseCase, Params as GParams, Output as GOutput } from './use-cases/get-connector-by-id.use-case'
import { ListConnectorsUseCase, Params as LParams, Output as LOutput } from './use-cases/list-connectors.use-case'
import { ApproveConnectorUseCase, Params as PParams, Output as POutput } from './use-cases/approve-connector.use-case'
import { DeleteConnectorUseCase, Params as DParams, Output as DOutput } from './use-cases/delete-connector.use-case'

export async function createConnector (props: CParams): Promise<COutput> {
    return new CreateConnectorUseCase().execute(props)
}

export async function updateConnector (props: UParams): Promise<UOutput> {
    return new UpdateConnectorUseCase().execute(props)
}

export async function getConnectorById (props: GParams): Promise<GOutput> {
    return new GetConnectorByIdUseCase().execute(props)
}

export async function listConnectors (props: LParams): Promise<LOutput> {
    return new ListConnectorsUseCase().execute(props)
}

export async function deleteConnector (props: DParams): Promise<DOutput> {
    return new DeleteConnectorUseCase().execute(props)
}

export async function approveConnector (props: PParams): Promise<POutput> {
    return new ApproveConnectorUseCase().execute(props)
}
