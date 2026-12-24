import { BaseEntity, createShares, SharePermission, ShareProps, ShareType } from 'nanosaas/common'
import { Connector, ConnectorAuth, ConnectorOAuth, ConnectorProps, isManagedByApplication } from '../entities'

export const CONNECTOR_SECRET_MASK = '********'

export const CONNECTOR_DESCRIPTION_CHARS = 300

const SERVICE = /^[a-z][a-z0-9_-]{0,39}$/

export interface ConnectorInput {
    name?: string
    description?: string
    url?: string
    headers?: Record<string, string>
    auth?: ConnectorAuth
    service?: string
    oauth?: ConnectorOAuth | null
    enabled?: boolean
    environment?: string
    sharedWith?: { type: ShareType, id: string }[]
}

type Fail = (message: string) => never

const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined

const address = (value: unknown, label: string, fail: Fail): string => {
    const candidate = text(value)

    try {
        const url = new URL(candidate ?? '')
        if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString()
    } catch {
        fail(`${label} must be a web address`)
    }

    return fail(`${label} must be a web address`)
}

const record = (value: unknown, label: string, fail: Fail): Record<string, string> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${label} must be an object of texts`)

    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.some(([key, item]) => !key.trim() || typeof item !== 'string')) return fail(`${label} must be an object of texts`)

    return Object.fromEntries(entries.map(([key, item]) => [key.trim(), item as string]))
}

const keepSecrets = (next: Record<string, string>, current?: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value === CONNECTOR_SECRET_MASK && current?.[key] !== undefined ? current[key] : value]))

const cleanOAuth = (input: ConnectorOAuth, current: ConnectorOAuth | undefined, fail: Fail): ConnectorOAuth => {
    const secret = text(input.clientSecret)
    const clientSecret = secret && secret !== CONNECTOR_SECRET_MASK ? secret : current?.clientSecret
    const scopes = input.scopes ?? current?.scopes
    const authorizationParams = input.authorizationParams ?? current?.authorizationParams

    if (!clientSecret) fail('An OAuth connector needs the client secret of its app')
    if (scopes !== undefined && (!Array.isArray(scopes) || scopes.some(scope => !text(scope)))) fail('scopes must be a list of texts')

    const authorizationEndpoint = input.authorizationEndpoint ?? current?.authorizationEndpoint
    const userInfoEndpoint = input.userInfoEndpoint ?? current?.userInfoEndpoint
    const scopeParameter = text(input.scopeParameter ?? current?.scopeParameter)
    const codeTokenPath = text(input.codeTokenPath ?? current?.codeTokenPath)
    const claims = input.claims ?? current?.claims

    return {
        ...(authorizationEndpoint ? { authorizationEndpoint: address(authorizationEndpoint, 'authorizationEndpoint', fail) } : {}),
        tokenEndpoint: address(input.tokenEndpoint ?? current?.tokenEndpoint, 'tokenEndpoint', fail),
        clientId: text(input.clientId ?? current?.clientId) ?? fail('An OAuth connector needs the client id of its app'),
        clientSecret,
        ...(scopes?.length ? { scopes: scopes.map(scope => scope.trim()) } : {}),
        ...(userInfoEndpoint ? { userInfoEndpoint: address(userInfoEndpoint, 'userInfoEndpoint', fail) } : {}),
        ...(authorizationParams && Object.keys(authorizationParams).length ? { authorizationParams: record(authorizationParams, 'authorizationParams', fail) } : {}),
        ...(scopeParameter ? { scopeParameter } : {}),
        ...(codeTokenPath ? { codeTokenPath } : {}),
        ...(claims && Object.keys(claims).length ? { claims: record(claims, 'claims', fail) } : {}),
    }
}

export function cleanConnector (input: ConnectorInput, fail: Fail, current?: ConnectorProps): ConnectorProps {
    const name = text(input.name ?? current?.name)
    const url = input.url !== undefined || current?.url ? address(input.url ?? current?.url, 'url', fail) : undefined

    if (!name || !url) fail('A connector needs a name and a url')

    const description = text(input.description ?? current?.description)
    if (description && description.length > CONNECTOR_DESCRIPTION_CHARS) fail(`description can have up to ${CONNECTOR_DESCRIPTION_CHARS} characters`)

    const auth = input.auth ?? current?.auth ?? ConnectorAuth.NONE
    if (!Object.values(ConnectorAuth).includes(auth)) fail(`auth must be one of ${Object.values(ConnectorAuth).join(', ')}`)

    const usesIntegration = auth === ConnectorAuth.API_KEY || auth === ConnectorAuth.OAUTH
    const service = usesIntegration ? text(input.service ?? current?.service) : undefined

    if (usesIntegration && !service) fail('A connector that each person connects needs a service, such as slack')
    if (service && !SERVICE.test(service)) fail('service is a lowercase word that can have numbers, dashes and underscores')

    const oauth = auth === ConnectorAuth.OAUTH ? cleanOAuth(input.oauth ?? {}, current?.oauth, fail) : undefined
    const headers = input.headers !== undefined ? keepSecrets(record(input.headers, 'headers', fail), current?.headers) : current?.headers
    let sharedWith: ShareProps[] | undefined = current?.sharedWith

    if (input.sharedWith !== undefined) {
        if (!Array.isArray(input.sharedWith)) fail('sharedWith must be a list of { type, id }')

        const recipients = input.sharedWith.map(item => {
            if (!item || !Object.values(ShareType).includes(item.type)) return fail(`sharedWith type must be one of ${Object.values(ShareType).join(', ')}`)

            try {
                return { type: item.type, id: String(BaseEntity.toObjectId(item.id)), permission: SharePermission.READ }
            } catch {
                return fail('sharedWith id must be an id')
            }
        })

        sharedWith = createShares(recipients)
    }

    return {
        ...(current?._id ? { _id: current._id } : {}),
        name,
        ...(description ? { description } : {}),
        url,
        type: 'http',
        auth,
        ...(service ? { service } : {}),
        ...(oauth ? { oauth } : {}),
        ...(headers && Object.keys(headers).length ? { headers } : {}),
        enabled: input.enabled ?? current?.enabled ?? true,
        ...((input.environment ?? current?.environment) ? { environment: input.environment ?? current?.environment } : {}),
        ...(sharedWith?.length ? { sharedWith } : {}),
    }
}

const endpointOf = (connector: ConnectorProps) => JSON.stringify([connector.url, connector.auth, connector.service, connector.oauth?.clientId, connector.oauth?.authorizationEndpoint, connector.oauth?.tokenEndpoint])

export const changesEndpoint = (next: ConnectorProps, current: ConnectorProps): boolean => endpointOf(next) !== endpointOf(current)

export function presentConnector (connector: ConnectorProps | Connector): ConnectorProps {
    const { headers, oauth, ...props } = connector instanceof Connector ? connector.toJSON() : connector
    const { trust, approvedHash, ...unpinned } = props
    const rest = props.auth === ConnectorAuth.USER_SESSION || isManagedByApplication({ auth: props.auth, oauth }) ? unpinned : props

    return {
        ...rest,
        ...(headers ? { headers: Object.fromEntries(Object.keys(headers).map(key => [key, CONNECTOR_SECRET_MASK])) } : {}),
        ...(oauth ? { oauth: { ...oauth, ...(oauth.clientSecret ? { clientSecret: CONNECTOR_SECRET_MASK } : {}) } } : {}),
    }
}
