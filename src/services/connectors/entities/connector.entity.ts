import { BaseEntity, BaseEntityProps } from 'nanosaas/common'
import { McpManifest, McpServer, McpStatus, McpTrust } from '@services/mcp-servers/entities'

export enum ConnectorAuth {
    NONE = 'none',
    SHARED = 'shared',
    API_KEY = 'api_key',
    OAUTH = 'oauth',
    USER_SESSION = 'user_session',
}

export interface ConnectorOAuth {
    authorizationEndpoint?: string
    tokenEndpoint?: string
    clientId?: string
    clientSecret?: string
    scopes?: string[]
    userInfoEndpoint?: string
    authorizationParams?: Record<string, string>
    scopeParameter?: string
    codeTokenPath?: string
    claims?: Record<string, string>
}

export const isManagedByApplication = (connector: { auth?: ConnectorAuth, oauth?: ConnectorOAuth }): boolean => connector.auth === ConnectorAuth.OAUTH && !connector.oauth?.authorizationEndpoint

export interface ConnectorProps extends BaseEntityProps {
    name?: string
    description?: string
    url?: string
    type?: 'http'
    headers?: Record<string, string>
    headersCipher?: string
    auth?: ConnectorAuth
    service?: string
    oauth?: ConnectorOAuth
    enabled?: boolean
    environment?: string
    trust?: McpTrust
    approvedHash?: string | null
    history?: McpManifest[]
    status?: McpStatus
    lastError?: string | null
}

export class Connector extends BaseEntity {
    static fromJSON (props: ConnectorProps): Connector {
        return new Connector(
            props,
            props.name || undefined,
            props.description || undefined,
            props.url || undefined,
            props.type || 'http',
            props.headers || undefined,
            props.auth || ConnectorAuth.NONE,
            props.service || undefined,
            props.oauth || undefined,
            props.enabled ?? true,
            props.environment || undefined,
            props.trust || undefined,
            props.approvedHash,
            props.history,
            props.status || undefined,
            props.lastError,
        )
    }

    constructor (
        props: ConnectorProps,
        public name?: string,
        public description?: string,
        public url?: string,
        public type: 'http' = 'http',
        public headers?: Record<string, string>,
        public auth: ConnectorAuth = ConnectorAuth.NONE,
        public service?: string,
        public oauth?: ConnectorOAuth,
        public enabled = true,
        public environment?: string,
        public trust?: McpTrust,
        public approvedHash?: string | null,
        public history?: McpManifest[],
        public status?: McpStatus,
        public lastError?: string | null,
    ) {
        super(props)
    }

    toJSON (): ConnectorProps {
        return {
            ...super.toJSON(),
            name: this.name,
            description: this.description,
            url: this.url,
            type: this.type,
            headers: this.headers,
            auth: this.auth,
            service: this.service,
            oauth: this.oauth,
            enabled: this.enabled,
            environment: this.environment,
            trust: this.trust,
            approvedHash: this.approvedHash,
            history: this.history,
            status: this.status,
            lastError: this.lastError,
        }
    }

    get usesIntegration (): boolean {
        return this.auth === ConnectorAuth.API_KEY || this.auth === ConnectorAuth.OAUTH
    }

    asServer (headers: Record<string, string> | undefined = this.headers): McpServer {
        return McpServer.fromJSON({
            name: this.name,
            url: this.url,
            type: this.type,
            headers: { ...headers },
            trust: this.trust,
            approvedHash: this.approvedHash,
            history: this.history,
            status: this.status,
            lastError: this.lastError,
        })
    }

    private takeState (server: McpServer): this {
        this.trust = server.trust
        this.approvedHash = server.approvedHash
        this.history = server.history
        this.status = server.status
        this.lastError = server.lastError

        return this
    }

    addManifest (manifest: McpManifest): this {
        return this.takeState(this.asServer().addManifest(manifest))
    }

    approve (hash: string): this {
        return this.takeState(this.asServer().approve(hash))
    }

    lockForNewEndpoint (): this {
        return this.takeState(this.asServer().lockForNewEndpoint())
    }
}
