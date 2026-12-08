import { BaseEntity, BaseEntityProps } from 'nanosaas/common'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { McpManifest, McpManifestDiff, McpStatus, McpTrust, buildManifest, diffManifests } from './mcp-manifest'

export * from './mcp-manifest'

type McpType = 'http'

export type McpListedTool = Awaited<ReturnType<Client['listTools']>>['tools'][number]

const MAX_HISTORY = 5
const MAX_ERROR_CHARS = 300
const MIN_SECRET_LENGTH = 4
const AUTH_SCHEME = /^[A-Za-z][\w-]*\s+/

export const MCP_HEADER_MASK = '********'

export interface McpServerProps extends BaseEntityProps {
    name?: string
    url?: string
    type?: McpType
    headers?: Record<string, string>
    headersCipher?: string
    trust?: McpTrust
    approvedHash?: string | null
    history?: McpManifest[]
    status?: McpStatus
    lastError?: string | null
    environment?: string
}

export interface PublicMcpServerProps extends Pick<
    McpServerProps,
    '_id' | '__v' | 'createdAt' | 'updatedAt' | 'name' | 'url' | 'type' | 'headers' | 'trust' | 'approvedHash' | 'status' | 'lastError' | 'environment'
> {
    latestManifestHash: string | null
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const maskUrl = (url?: unknown): string | undefined => {
    if (typeof url !== 'string' || !url) return undefined

    try {
        const parsed = new URL(url)
        parsed.username = ''
        parsed.password = ''
        parsed.hash = ''
        for (const key of new Set(parsed.searchParams.keys())) parsed.searchParams.set(key, MCP_HEADER_MASK)
        return parsed.toString()
    } catch {
        return MCP_HEADER_MASK
    }
}

const maskHeaders = (headers?: unknown): Record<string, string> | undefined => {
    if (!isPlainObject(headers)) return undefined

    const keys = Object.keys(headers)
    if (!keys.length) return undefined

    return Object.fromEntries(keys.map(key => [key, MCP_HEADER_MASK]))
}

const collectSecrets = (headers?: unknown, url?: unknown): string[] => {
    const secrets = new Set<string>()

    if (isPlainObject(headers)) {
        for (const value of Object.values(headers)) {
            if (typeof value !== 'string') continue
            const trimmed = value.trim()
            if (trimmed.length < MIN_SECRET_LENGTH) continue

            if (AUTH_SCHEME.test(value)) {
                const bare = value.replace(AUTH_SCHEME, '').trim()
                if (!bare) continue
                if (bare.length >= MIN_SECRET_LENGTH) secrets.add(bare)
            }

            secrets.add(value)
            if (trimmed.length >= MIN_SECRET_LENGTH) secrets.add(trimmed)
        }
    }

    if (typeof url === 'string' && url) {
        try {
            const parsed = new URL(url)
            if (parsed.password.length >= MIN_SECRET_LENGTH) secrets.add(parsed.password)
            if (parsed.username.length >= MIN_SECRET_LENGTH) secrets.add(parsed.username)
            for (const queryValue of parsed.searchParams.values()) {
                if (queryValue.length >= MIN_SECRET_LENGTH) secrets.add(queryValue)
            }
        } catch {
            // Ignore malformed URLs during secret extraction
        }
    }

    return [...secrets].sort((a, b) => b.length - a.length)
}

const redactSecrets = (text: string, headers?: unknown, url?: unknown): string => {
    let message = text
    if (typeof url === 'string' && url) message = message.split(url).join('[url]')
    for (const secret of collectSecrets(headers, url)) message = message.split(secret).join('***')

    return message
}

export function toPublicMcpServer (server: McpServer | McpServerProps): PublicMcpServerProps {
    const raw = server && typeof (server as McpServer).toJSON === 'function' ? (server as McpServer).toJSON() : server
    if (!isPlainObject(raw)) return { latestManifestHash: null }

    const maskedHeaders = maskHeaders(raw.headers)
    const maskedUrl = maskUrl(raw.url)
    const lastError = typeof raw.lastError === 'string' ? redactSecrets(raw.lastError, raw.headers, raw.url) : (raw.lastError as string | null | undefined)
    const history = Array.isArray(raw.history) ? raw.history : undefined
    const latestHash = isPlainObject(history?.[0]) && typeof history[0].hash === 'string' ? history[0].hash : null

    return {
        ...(raw._id !== undefined ? { _id: raw._id as McpServerProps['_id'] } : {}),
        ...(raw.__v !== undefined ? { __v: raw.__v as McpServerProps['__v'] } : {}),
        ...(raw.createdAt !== undefined ? { createdAt: raw.createdAt as McpServerProps['createdAt'] } : {}),
        ...(raw.updatedAt !== undefined ? { updatedAt: raw.updatedAt as McpServerProps['updatedAt'] } : {}),
        ...(raw.name !== undefined ? { name: raw.name as string } : {}),
        ...(maskedUrl !== undefined ? { url: maskedUrl } : {}),
        ...(raw.type !== undefined ? { type: raw.type as McpType } : {}),
        ...(maskedHeaders !== undefined ? { headers: maskedHeaders } : {}),
        ...(raw.trust !== undefined ? { trust: raw.trust as McpTrust } : {}),
        ...(raw.approvedHash !== undefined ? { approvedHash: raw.approvedHash as string | null } : {}),
        ...(raw.status !== undefined ? { status: raw.status as McpStatus } : {}),
        ...(lastError !== undefined ? { lastError } : {}),
        ...(raw.environment !== undefined ? { environment: raw.environment as string } : {}),
        latestManifestHash: latestHash,
    }
}

export class McpServer extends BaseEntity {
    mcpClient?: Client

    static fromJSON (props: McpServerProps) {
        return new McpServer(
            props,
            props.name || undefined,
            props.url || undefined,
            props.type || undefined,
            props.headers || undefined,
            props.trust || undefined,
            props.approvedHash,
            props.history,
            props.status || undefined,
            props.lastError,
            props.environment,
        )
    }

    constructor (
        private readonly props: McpServerProps,
        public name?: string,
        public url?: string,
        public type?: McpType,
        public headers?: Record<string, string>,
        public trust?: McpTrust,
        public approvedHash?: string | null,
        public history?: McpManifest[],
        public status?: McpStatus,
        public lastError?: string | null,
        public environment?: string,
    ) {
        super(props)
    }

    toJSON (): McpServerProps {
        return {
            ...super.toJSON(),
            name: this.name,
            url: this.url,
            type: this.type,
            headers: this.headers,
            trust: this.trust,
            approvedHash: this.approvedHash,
            history: this.history,
            status: this.status,
            lastError: this.lastError,
            environment: this.environment,
        }
    }

    toPublicJSON (): PublicMcpServerProps {
        return toPublicMcpServer(this)
    }

    get latest (): McpManifest | undefined {
        return this.history?.[0]
    }

    get approved (): McpManifest | undefined {
        return this.approvedHash ? this.history?.find(manifest => manifest.hash === this.approvedHash) : undefined
    }

    diffAgainst (manifest: McpManifest): McpManifestDiff {
        return diffManifests(this.approved, manifest)
    }

    initialize (): this {
        this.trust = 'locked'
        this.approvedHash = null
        this.history = []
        this.status = 'unknown'
        this.lastError = null
        return this
    }

    lockForNewEndpoint (): this {
        this.trust = 'locked'
        this.approvedHash = null
        this.status = 'unknown'
        this.lastError = null
        return this
    }

    approve (hash: string): this {
        if (this.latest?.hash !== hash) throw new Error('The Mcp Server manifest changed since it was reviewed, review it again')
        this.trust = 'approved'
        this.approvedHash = hash
        return this
    }

    block (): this {
        this.trust = 'blocked'
        return this
    }

    addManifest (manifest: McpManifest): this {
        const history = this.history ?? []
        if (history[0]?.hash !== manifest.hash) {
            const kept = [manifest, ...history.filter(item => item.hash !== manifest.hash)].slice(0, MAX_HISTORY)
            const approved = this.approved
            if (approved && !kept.some(item => item.hash === approved.hash)) kept[kept.length - 1] = approved
            this.history = kept
        }
        this.status = 'ok'
        this.lastError = null
        return this
    }

    markError (error: unknown): this {
        const message = redactSecrets(error instanceof Error ? error.message : String(error), this.headers, this.url)
        this.status = 'error'
        this.lastError = message.slice(0, MAX_ERROR_CHARS)
        return this
    }

    async inspect (client: Client): Promise<{ manifest: McpManifest, tools: McpListedTool[] }> {
        const tools: McpListedTool[] = []
        let cursor: string | undefined
        do {
            const page = await client.listTools(cursor ? { cursor } : undefined)
            tools.push(...page.tools)
            cursor = page.nextCursor
        } while (cursor)
        return { manifest: buildManifest({ instructions: client.getInstructions(), tools }), tools }
    }

    async fetchManifest (timeoutMs = 10000): Promise<McpManifest> {
        let timer: NodeJS.Timeout | undefined
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Connection timed out')), timeoutMs)
        })
        try {
            return await Promise.race([this.connect().then(client => this.inspect(client)).then(({ manifest }) => manifest), timeout])
        } finally {
            clearTimeout(timer)
            await this.disconnect().catch(() => undefined)
        }
    }

    async connect (): Promise<Client> {
        if (!this.url) throw new Error(`[McpServer] "${this.name}" is missing a url`)
        if (this.type !== 'http') throw new Error(`[McpServer] "${this.name}" has an unsupported type "${this.type}", only "http" is allowed`)

        const transport = new StreamableHTTPClientTransport(new URL(this.url), {
            requestInit: { headers: this.headers ?? {} },
        })

        const client = new Client({ name: `open-loops-${this.name ?? 'mcp'}`, version: '1.0.0' })
        await client.connect(transport)

        this.mcpClient = client
        return client
    }

    async disconnect (): Promise<void> {
        await this.mcpClient?.close()
        this.mcpClient = undefined
    }
}
