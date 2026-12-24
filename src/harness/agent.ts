import { withProfile } from './actor-profile'
import { ObjectId } from 'nanosaas/db'
import { Logger, reportError, ActorLike, RequestContext } from 'nanosaas/common'
import { listGroupsOfUser } from 'nanosaas/groups'
import { OrganizationRepository, resolveOrganization } from 'nanosaas/organizations'
import { McpServer, McpServerProps, McpManifest, McpManifestDiff, needsUserReview } from '@services/mcp-servers/entities'
import { createChat, updateChat, getChatById, setChatOrganization, claimChatRun, renewChatRun, releaseChatRun } from '@services/chats'
import { Chat, ChatProps } from '@services/chats/entities/chat.entity'
import { ChatMessage, MessageSource } from '@services/chats/entities/chat-message.entity'
import { ChatSettingsProps, ExecutionMode } from '@services/chats/entities/chat-settings.entity'
import {
    createAgentTask,
    updateAgentTask,
    getAgentTaskById,
    listAgentTasksByChat,
    createAgentAction,
    updateAgentAction,
    listAgentActionsByTask,
} from '@services/tasks'
import { AgentTask, TaskStatus } from '@services/tasks/entities/agent-task.entity'
import { AgentAction } from '@services/tasks/entities/agent-action.entity'
import { createAgentTraces } from '@services/traces'
import { Tool } from '@tools/tool'
import { Guard, GuardResult, InputGuardContext } from '@guardrails/guard'
import { DEFAULT_MAX_INPUT_LENGTH, DEFAULT_RUN_LEASE_MS, GUARD_FAILURE_REPLY, RUN_LEASE_RENEWALS } from '@common/constants'
import { approvalRequest, confirmationGate, mcpChangeReview, autonomousAnswer } from './skills'
import { writtenByUser } from './utils/destination'
import { DEFAULT_MEMORY_CHARS, MemoryOptions, MemoryOutput, markReminded, memoryActivity, memoryView, saveChanges, todayOf } from './memory'
import { listMemories } from '@services/memories'
import type { MemoryProps } from '@services/memories/entities'
import { inputCheck } from '@guardrails/input/input-check'
import { createBlockInputOversize } from '@guardrails/input/create-block-input-oversize'
import { listAllMcpServersByUser, verifyMcpServerConnection, decideMcpServerTrust } from '@services/mcp-servers'
import { findVisibleConnector, listVisibleConnectors, ConnectorVisibility, StoredConnector } from '@services/connectors/visible'
import { connectorVisibility } from '@services/connectors/person'
import { connectorKey } from '@services/connectors/connector-key'
import { ConnectorCredentialError, ConnectorCredentialFailure, resolveConnectorHeaders } from '@services/connectors/credentials'
import { rankToolsByKeywords, WeightedKeyword, ScoredTool } from './utils/rank-tools-by-keywords'
import { AgentIdentity, AgentLoop, AgentLoopNode, AgentProductInfo, Harness, RunContext } from './agent-loop'
import { AgentStatus, ActivityListener } from './agent-state'
import { AgentWorkspace } from './workspace'
import { AttachmentUpload, AttachmentView, AttachmentsConfig, ImageError, ResolvedAttachmentsConfig, attachmentRefs, imagesOf, resolveAttachmentsConfig, saveAttachments, validateAttachments } from './attachments'
import { RunFiles } from './run-files'
import type { FilesConfig } from '@services/files'
import { ResolvedFilesConfig, resolveFilesConfig } from '@services/files/utils/settings'
import { ToolPipeline, ToolPipelineRunOptions } from './tool-pipeline'
import { NATIVE_TOOLS } from './native-tools'
import { createFileTools } from './file-tools'
import { HarnessTool, assertToolName } from '@tools/harness-tool'
import { createForkTools, validateForkOptions, DEFAULT_MAX_FORK_DEPTH } from './fork-tools'
import type { ForkOptions } from './fork-tools'
import { countForks } from '@services/forks'
import { ContextSearchOptions, ContextSearchParams, ContextSource, readContextItem, searchInContext } from './context-search'
import { CHARS_PER_TOKEN, CompactionOptions, CompactionSettings, DEFAULT_COMPACTION, compactionActivity, historyOf, planCompaction } from './history'
import { historySummarizer } from './skills/history-summarizer'
import { imageTranscriber } from './skills/image-transcriber'
import { toolNamespace, uniqueToolNamespace } from './utils/tool-namespace'
import { buildToolCatalog, isDeclarable, needsSearch, McpIndexEntry } from './tool-catalog'
import { LLMError } from '@clients/llm/llm-error'
import { UsageLimit, UsageLimitError, USAGE_LIMIT_REACHED, checkUsageLimit, validateUsageLimit } from './usage-limit'
import { checkSpendingQuotas } from '@services/quotas/module'
import { QUOTA_CHECK_FAILED, SPENDING_QUOTA_REACHED, SpendingQuotaError } from '@services/quotas/spending-quota-error'
import { SpendingQuotaStatus } from '@services/quotas/spending-quota-status'
import { runWithSpendOrganization } from '@services/llmcalls/utils/spend-attribution'
import { runWithRunSpend, runSpend } from '@services/llmcalls/utils/run-spend'
import { runWithModelRequestTransform, TransformModelRequest } from '@clients/llm/request-transform'
import { isSelectableThinkingEffort, SELECTABLE_THINKING_EFFORTS, SelectableThinkingEffort, LLMImage } from '@clients/llm/llm-types'
import { ModelRef, modelLimits, resolveModel, supportsImages, toModelRef } from '@clients/llm/model-resolution'

const MCP_CONNECT_RETRY_DELAYS_MS = [1000, 2000]
const MCP_DESCRIPTION_CHARS = 300
const MAX_AUTOMATIC_ANSWERS = 3
const ORGANIZATION_UNRESOLVED = 'The organization of the run could not be resolved, only the tool sources without organization are available'
const AUTOMATIC_ANSWER_RESULTS = 5
const AUTOMATIC_ANSWER_RESULT_CHARS = 1500
const MAX_APP_CONTEXT_CHARS = 4000
const BEARER_PREFIX = /^Bearer /
const MAX_LISTED_FILES = 30
const MAX_SUMMARY_CHARS = 6000

const CREDENTIAL_REASONS: Record<ConnectorCredentialFailure, string> = {
    [ConnectorCredentialFailure.NEEDS_CONNECTION]: 'the user has not connected it',
    [ConnectorCredentialFailure.NEEDS_SESSION]: 'the run has no session of the user',
    [ConnectorCredentialFailure.REVOKED]: 'the connection of the user was revoked',
}

type McpAccess = 'blocked' | 'not_connected' | 'unavailable' | 'ready' | 'first_use' | 'changed'

export interface TrustedMcp {
    name: string
    url: string
    headers?: Record<string, string>
}

export interface McpRunOptions {
    trustedMcps?: TrustedMcp[]
    organizationId?: string
    connectorTokens?: Record<string, string>
    appContext?: string
    spendingQuotas?: { plan?: string }
    approvedTools?: string[]
}

interface McpEntry {
    id: string
    name: string
    namespace: string
    internal?: boolean
    connector?: StoredConnector
    server: McpServer
    tools: Tool[]
    access: McpAccess
    hash?: string
    diff?: McpManifestDiff
    question?: string
    connection?: Promise<void>
}

export const AGENT_ERROR_CODES = {
    NODE_NOT_FOUND: 'AGENT_NODE_NOT_FOUND',
    RUN_FAILED: 'AGENT_RUN_FAILED',
    MAX_ITERATIONS_REACHED: 'AGENT_MAX_ITERATIONS_REACHED',
    USAGE_LIMIT_REACHED,
    SPENDING_QUOTA_REACHED,
    QUOTA_CHECK_FAILED,
    RUN_COST_LIMIT_REACHED: 'AGENT_RUN_COST_LIMIT_REACHED',
    RUN_DEADLINE_REACHED: 'AGENT_RUN_DEADLINE_REACHED',
    CHAT_BUSY: 'AGENT_CHAT_BUSY',
    CHAT_LOCK_LOST: 'AGENT_CHAT_LOCK_LOST',
} as const

const CHAT_BUSY_MESSAGE = 'This conversation is still running. Try again when it finishes.'

const CHAT_LOCK_LOST_MESSAGE = 'The run stopped because another run took over the conversation. Try again.'

export enum RunLimitReason {
    COST = 'cost',
    DEADLINE = 'deadline',
}

export interface RunLimit {
    maxCostUsd?: number
    deadline?: Date
}

export type { CompactionOptions, ContextSearchOptions, MemoryOptions, ForkOptions }

export interface TaskContextOptions {
    maxPromptTokens?: number
    keepRecentTurns?: number
}

export interface AgentOptions {
    loop: AgentLoop
    tools?: Tool[]
    guards?: Guard[]
    maxInputLength?: number
    identity?: AgentIdentity
    productInfo?: AgentProductInfo
    maxIterations?: number
    runLeaseMs?: number
    strictMode?: boolean
    stopOnUsageLimit?: boolean
    fallbackModel?: { provider: string, model: string }
    imageModel?: { provider: string, model: string }
    files?: FilesConfig
    attachments?: AttachmentsConfig
    compaction?: CompactionOptions
    taskContext?: TaskContextOptions
    contextSearch?: ContextSearchOptions
    memory?: MemoryOptions
    forks?: ForkOptions
    transformModelRequest?: TransformModelRequest
}

export interface AgentRunResult {
    data?: Chat
    error?: string
    errorCode?: string
    usageLimit?: { used: number, limit: number, period: UsageLimit['period'] }
    spendingQuota?: SpendingQuotaStatus
    runLimit?: { reason: RunLimitReason, spentUsd: number }
    spentUsd?: number
}

interface ChatInput {
    message: string
    chatId?: string
    messageId?: string
    attachments?: AttachmentUpload[]
    source?: 'user' | 'fork'
}

type HookType = 'pre_execution' | 'post_execution'

// The model reads the results of its last turn in full and finds the rest in its state and in the workspace: the prompt of reasoning_engine already says so for large outputs, which are shown in full only in the cycle after they arrive.
const DEFAULT_KEEP_RECENT_TURNS = 1

const validateTrustedMcps = (mcps: TrustedMcp[] = []): TrustedMcp[] => {
    const names = new Set<string>()

    for (const mcp of mcps) {
        if (!mcp?.name || !mcp?.url) throw new Error('[AGENT] A trusted MCP needs a name and a url')
        if (names.has(mcp.name)) throw new Error(`[AGENT] There is already a trusted MCP named "${mcp.name}"`)

        names.add(mcp.name)
    }

    return mcps
}

const validateConnectorTokens = (tokens: Record<string, string> = {}): Map<string, string> => {
    if (typeof tokens !== 'object' || Array.isArray(tokens) || Object.values(tokens).some(token => typeof token !== 'string')) throw new Error('[AGENT] connectorTokens must be an object of texts')

    const entries = Object.entries(tokens).map(([name, token]) => [connectorKey(name), token] as const)
    if (new Set(entries.map(([key]) => key)).size !== entries.length) throw new Error('[AGENT] connectorTokens names the same connector more than once')

    return new Map(entries)
}

const cleanAppContext = (context?: string): string | undefined => {
    if (context === undefined) return undefined
    if (typeof context !== 'string' || context.length > MAX_APP_CONTEXT_CHARS) throw new Error(`[AGENT] appContext must be a text of up to ${MAX_APP_CONTEXT_CHARS} characters`)

    return context.trim() || undefined
}

export class Agent {
    private readonly logger = new Logger()

    private readonly _loop: AgentLoop
    private readonly _identity?: AgentIdentity
    private readonly _productInfo?: AgentProductInfo
    private readonly maxIterations?: number
    private readonly strictMode: boolean
    private readonly stopOnUsageLimit?: boolean
    private usageLimit?: UsageLimit
    private spendingQuotas?: McpRunOptions['spendingQuotas']
    private runLimit?: RunLimit
    private readonly forkOptions?: ForkOptions
    private readonly transformModelRequest?: TransformModelRequest
    private approvedTools: string[] = []
    private readonly runLeaseMs: number
    private lockedChatId?: string
    private lockTimer?: ReturnType<typeof setInterval>
    private lockLost = false
    private runLimitReached?: AgentRunResult['runLimit']
    private readonly fallbackModel?: ModelRef
    private readonly imageModel?: ModelRef
    private readonly filesConfig?: ResolvedFilesConfig
    private readonly attachmentLimits: ResolvedAttachmentsConfig
    private runFilesOfRun?: RunFiles
    private model?: ModelRef
    private thinkingEffort?: SelectableThinkingEffort
    private _tools: Tool[]
    private trustedMcps: TrustedMcp[] = []
    private connectorTokens: Map<string, string> = new Map()
    private appContext?: string
    private organizationId?: string
    private organizationLookup?: Promise<string | undefined>
    private organizationFailed = false
    private _mcps: McpEntry[] = []
    private mcpListing?: Promise<void>
    private mcpListingFailed = false
    private _preHooks: Function[] = []
    private _postHooks: Function[] = []
    private _activityListeners: ActivityListener[] = []
    private _guards: Guard[] = []
    private awaitingConfirmation = false

    private readonly compaction: CompactionSettings
    private readonly taskContext: Required<Pick<TaskContextOptions, 'keepRecentTurns'>> & TaskContextOptions
    private readonly compactionModel?: ModelRef
    private readonly contextSearch?: ContextSearchOptions
    private readonly memoryOptions: Required<MemoryOptions>
    private memories?: MemoryProps[]
    private readExternalContent = false

    private currentChat: Chat
    private chatOptions?: ChatSettingsProps
    private actor?: ActorLike
    private requestContext?: RequestContext
    private currentMessage: string = ''
    private messageSource: 'user' | 'fork' = 'user'
    private uploads: AttachmentUpload[] = []
    private attachments?: AttachmentView[]
    private images?: LLMImage[]
    private pendingAttachments?: Promise<AttachmentView[]>
    private userMessage?: ChatMessage
    private answerId: string = ''
    private userMessageId?: string
    private iteration = 0
    private replyCount = 0
    private stopLoop = false
    private stopRequested = false
    private workspace?: AgentWorkspace
    private pipeline?: ToolPipeline
    private readonly snapshots = new Map<string, string>()

    private pendingNextNode?: string

    static async interruptExecution (chatId: string, actor: ActorLike): Promise<void> {
        const logger = new Logger()

        logger.debug('[AGENT] Interrupt execution triggered')

        await updateChat({
            id: chatId,
            payload: { state: { stopRequested: true } },
            actor,
        })
    }

    static async createChatSession (actor: ActorLike, loop?: AgentLoop, organizationId?: string): Promise<Chat> {
        if (!actor) throw new Error('[AGENT] actor is required to create a new chat')

        const newChat = Chat.withDefaults(loop?.name, organizationId)

        const data = await createChat({
            payload: newChat.toJSON(),
            organizationId,
            actor,
        })

        if (!data) throw new Error('[AGENT] There was an error creating the chat')

        return Chat.fromJSON(data)
    }

    constructor (agentOptions: AgentOptions) {
        if (!agentOptions?.loop) throw new Error('[AGENT] An AgentLoop instance is required')

        this._loop = agentOptions.loop
        this.transformModelRequest = agentOptions.transformModelRequest
        this._tools = []
        for (const tool of agentOptions.tools ?? []) this.addTool(tool)

        if (agentOptions.forks) {
            validateForkOptions(agentOptions.forks)
            this.forkOptions = agentOptions.forks
            this._tools.push(...createForkTools(agentOptions.forks, {
                actor: () => this.actor!,
                chatId: () => this.currentChat?._id?.toString(),
                organizationId: () => this.currentChat?.organizationId ? String(this.currentChat.organizationId) : undefined,
                depth: maxDepth => this.chatDepth(maxDepth),
                tools: () => this.tools,
            }))
        }
        this._identity = agentOptions.identity
        this._productInfo = agentOptions.productInfo
        this.maxIterations = agentOptions.maxIterations
        this.strictMode = agentOptions.strictMode ?? false
        this.stopOnUsageLimit = agentOptions.stopOnUsageLimit

        this.runLeaseMs = agentOptions.runLeaseMs ?? DEFAULT_RUN_LEASE_MS
        if (!(Number.isInteger(this.runLeaseMs) && this.runLeaseMs >= RUN_LEASE_RENEWALS)) throw new Error(`[AGENT] runLeaseMs must be an integer of at least ${RUN_LEASE_RENEWALS}`)

        if (agentOptions.fallbackModel) {
            this.fallbackModel = toModelRef(agentOptions.fallbackModel)
            if (!this.fallbackModel) throw new Error('[AGENT] fallbackModel needs a provider and a model')
        }

        if (agentOptions.imageModel) {
            this.imageModel = toModelRef(agentOptions.imageModel)
            if (!this.imageModel) throw new Error('[AGENT] imageModel needs a provider and a model')
        }

        this.attachmentLimits = resolveAttachmentsConfig(agentOptions.attachments)
        this.filesConfig = agentOptions.files ? resolveFilesConfig(agentOptions.files) : undefined

        if (this.filesConfig && this.attachmentLimits.maxImageBytes > this.filesConfig.maxFileBytes) throw new Error('[AGENT] attachments.maxImageBytes cannot be greater than files.maxFileBytes: an image that large could not be stored')

        if (this.filesConfig) {
            this._tools = [...this._tools, ...createFileTools({
                actor: () => this.actor!,
                organizationId: () => this.filesOrganization(),
                link: id => this.fileLinkOf(id),
                text: id => this.fileText(id),
            })]
        }

        const { model: compactionModel, ...compaction } = agentOptions.compaction ?? {}
        this.compaction = { ...DEFAULT_COMPACTION, ...compaction }

        if (!(this.compaction.keepTokens > 0 && this.compaction.triggerTokens > this.compaction.keepTokens)) throw new Error('[AGENT] compaction needs triggerTokens greater than keepTokens, and keepTokens greater than 0')

        if (compactionModel) {
            this.compactionModel = toModelRef(compactionModel)
            if (!this.compactionModel) throw new Error('[AGENT] compaction.model needs a provider and a model')
        }

        this.taskContext = { keepRecentTurns: DEFAULT_KEEP_RECENT_TURNS, ...agentOptions.taskContext }

        if (!Number.isInteger(this.taskContext.keepRecentTurns) || this.taskContext.keepRecentTurns < 1) throw new Error('[AGENT] taskContext.keepRecentTurns must be a whole number greater than 0')
        if (this.taskContext.maxPromptTokens !== undefined && !(Number.isInteger(this.taskContext.maxPromptTokens) && this.taskContext.maxPromptTokens > 0)) throw new Error('[AGENT] taskContext.maxPromptTokens must be a whole number greater than 0')

        this.contextSearch = agentOptions.contextSearch
        this.memoryOptions = { enabled: true, maxChars: DEFAULT_MEMORY_CHARS, ...agentOptions.memory }

        this.addGuard(createBlockInputOversize(agentOptions.maxInputLength ?? DEFAULT_MAX_INPUT_LENGTH))
        this.addGuard(inputCheck)

        for (const guard of agentOptions.guards ?? []) this.addGuard(guard)

        this.currentChat = Chat.withDefaults(this._loop.name)
    }

    get tools () {
        return [...this._tools, ...this._mcps.flatMap(entry => entry.tools)]
    }

    get mcps () {
        return this._mcps.map(entry => entry.server)
    }

    private get executionMode (): ExecutionMode {
        return this.chatOptions?.executionMode ?? 'interactive'
    }

    get notifyOnCompletion () {
        return this.currentChat?.settings?.notifyOnCompletion
    }

    get lastAssistantAnswer () {
        return this.currentChat.lastAnswer
    }

    async run (props: { input: ChatInput; options?: ChatSettingsProps; actor: ActorLike; requestContext?: RequestContext; usageLimit?: UsageLimit; runLimit?: RunLimit } & McpRunOptions): Promise<AgentRunResult> {
        try {
            const execute = () => runWithModelRequestTransform(this.transformModelRequest, () => this.execute(props))
            const result = await runWithRunSpend(async () => ({ ...await runWithSpendOrganization(() => this.currentChat?.organizationId?.toString(), execute), spentUsd: runSpend() }))

            return this.lockLost ? { error: CHAT_LOCK_LOST_MESSAGE, errorCode: AGENT_ERROR_CODES.CHAT_LOCK_LOST } : result
        } finally {
            await this.releaseChat()
        }
    }

    private async acquireChat (chatId: string): Promise<boolean> {
        if (await claimChatRun({ id: chatId, holder: this.answerId, leaseMs: this.runLeaseMs, actor: this.actor })) {
            this.holdChat(chatId)

            return true
        }

        const existing = await getChatById({ id: chatId, select: { _id: 1 }, actor: this.actor })

        return !existing?._id
    }

    private holdChat (chatId: string): void {
        this.lockedChatId = chatId
        this.lockTimer = setInterval(() => void this.renewChat(), Math.floor(this.runLeaseMs / RUN_LEASE_RENEWALS))
        this.lockTimer.unref?.()
    }

    private async renewChat (): Promise<void> {
        try {
            if (await renewChatRun({ id: this.lockedChatId!, holder: this.answerId, leaseMs: this.runLeaseMs, actor: this.actor })) return

            this.lockLost = true
            this.stopLoop = true
            clearInterval(this.lockTimer)
            this.logger.error({ chatId: this.lockedChatId }, '[AGENT] The run lost the reservation of its chat, so it stops without saving')
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] The reservation of the chat could not be renewed')
        }
    }

    private async releaseChat (): Promise<void> {
        clearInterval(this.lockTimer)

        const chatId = this.lockedChatId
        this.lockedChatId = undefined

        if (!chatId || this.lockLost) return

        try {
            await releaseChatRun({ id: chatId, holder: this.answerId, actor: this.actor })
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] The chat could not be released, it stays reserved until its lease ends')
        }
    }

    private async execute (props: Parameters<Agent['run']>[0]): Promise<AgentRunResult> {
        try {
            const { input, options, actor, requestContext, trustedMcps, connectorTokens, appContext, organizationId, usageLimit, spendingQuotas, runLimit, approvedTools } = props || {}
            const { chatId, message } = input || {}

            this.logger.debug({ chatId, message, attachments: input?.attachments?.map(attachment => attachment?.name) }, '[AGENT] Agent started')

            if (!this._loop?.nodes || !this._loop?.initialNode) throw new Error('[AGENT] Loop is missing')
            if (!message) throw new Error('[AGENT] Message is required')
            if (!actor) throw new Error('[AGENT] actor is required')

            this.stopLoop = false
            this.lockLost = false
            this.approvedTools = Array.isArray(approvedTools) ? approvedTools.filter(name => typeof name === 'string') : []
            this.runLimit = validateRunLimit(runLimit)
            this.runLimitReached = undefined
            this.stopRequested = false
            this.pendingNextNode = undefined
            this.replyCount = 0
            this.mcpListing = undefined
            this.mcpListingFailed = false
            this._mcps = []
            this.workspace = undefined
            this.runFilesOfRun = undefined
            this.pipeline = undefined
            this.snapshots.clear()
            this.iteration = 0
            this.userMessageId = undefined
            this.awaitingConfirmation = false
            this.memories = undefined
            this.readExternalContent = false

            this.actor = await withProfile(actor)
            this.requestContext = requestContext
            this.currentMessage = message
            this.messageSource = input.source === 'fork' ? 'fork' : 'user'
            this.attachments = undefined
            this.images = undefined
            this.pendingAttachments = undefined
            this.userMessage = undefined
            this.uploads = validateAttachments(input.attachments, this.attachmentLimits)
            if (!this.filesConfig && this.uploads.some(upload => upload.fileId)) throw new Error('[AGENT] An attachment with a fileId needs the files option')
            this.chatOptions = options
            this.trustedMcps = validateTrustedMcps(trustedMcps)
            this.connectorTokens = validateConnectorTokens(connectorTokens)
            this.appContext = cleanAppContext(appContext)
            this.organizationId = organizationId
            this.organizationLookup = undefined
            this.organizationFailed = false
            this.model = undefined
            this.thinkingEffort = undefined
            this.usageLimit = usageLimit
            this.spendingQuotas = spendingQuotas

            if (usageLimit) validateUsageLimit(usageLimit)
            if (options?.thinkingEffort !== undefined && !isSelectableThinkingEffort(options.thinkingEffort)) throw new Error(`[AGENT] thinkingEffort must be one of ${SELECTABLE_THINKING_EFFORTS.join(', ')}`)
            if (Boolean(options?.modelProvider) !== Boolean(options?.modelName)) throw new Error('[AGENT] Set both modelProvider and modelName, or neither')
            this.answerId = new ObjectId().toString()

            if (usageLimit) {
                try {
                    await checkUsageLimit(usageLimit, actor)
                } catch (error: any) {
                    if (error instanceof UsageLimitError) return this.usageLimitResult(error, await this.saveBlockedMessage(chatId))
                    throw error
                }
            }

            if (spendingQuotas) {
                try {
                    await this.checkSpending(chatId)
                } catch (error: any) {
                    if (error instanceof SpendingQuotaError) return this.spendingQuotaResult(error, await this.saveBlockedMessage(chatId))

                    this.logger.error({ error: error?.message ?? error }, '[AGENT] The spending quotas could not be checked')
                    await this.reportFailure(error, { stage: 'spending-quotas' })

                    return { error: error?.userMessage ?? 'The spending quotas could not be checked. Try again in a few minutes.', errorCode: QUOTA_CHECK_FAILED }
                }
            }

            if (chatId && !await this.acquireChat(chatId)) return { error: CHAT_BUSY_MESSAGE, errorCode: AGENT_ERROR_CODES.CHAT_BUSY }

            const proceed = await this.preRunner(chatId)

            if (proceed) {
                if (await this.resolveConfirmation()) await this.runLoop()

                await this.postRunner()
            } else {
                await this.finishBlocked()
            }

            return { data: this.currentChat, ...(this.runLimitReached ? { runLimit: this.runLimitReached } : {}) }
        } catch (error: any) {
            const message = error?.message ?? String(error)

            this.logger.error({ error: message, stack: error?.stack }, '[AGENT] Run failed')
            const llmError = error instanceof LLMError ? error : undefined
            const limitError = error instanceof UsageLimitError ? error : undefined
            const quotaError = error instanceof SpendingQuotaError ? error : undefined
            const known = llmError ?? limitError ?? quotaError
            const reported = known?.userMessage ?? message

            await this.failRun(reported, known)

            if (limitError) return this.usageLimitResult(limitError, this.currentChat?._id ? this.currentChat : undefined)
            if (quotaError) return this.spendingQuotaResult(quotaError, this.currentChat?._id ? this.currentChat : undefined)

            await this.reportFailure(error, llmError ? { code: llmError.code } : {})

            return { data: this.currentChat?._id ? this.currentChat : undefined, error: reported }
        }
    }

    stopAgent () {
        this.stopLoop = true
    }

    addTool (tool: Tool) {
        if (this._tools.includes(tool)) return

        assertToolName(tool.name, this._tools.map(own => own.name))
        this._tools.push(tool)
    }

    addHook (type: HookType, fn: Function) {
        if (type === 'pre_execution') this._preHooks.push(fn)
        if (type === 'post_execution') this._postHooks.push(fn)
    }

    onActivity (listener: ActivityListener): () => void {
        this._activityListeners.push(listener)

        return () => {
            this._activityListeners = this._activityListeners.filter(candidate => candidate !== listener)
        }
    }

    private emitActivity (activity: string): void {
        for (const listener of this._activityListeners) {
            try {
                listener(activity)
            } catch (error: any) {
                this.logger.warn({ error: error?.message ?? error }, '[AGENT] An activity listener failed')
                void this.reportFailure(error, { listener: 'activity' })
            }
        }
    }

    addGuard (guard: Guard) {
        this._guards.push(guard)
    }

    private async preRunner (chatId?: string): Promise<boolean> {
        let chatData: ChatProps | undefined | null

        if (chatId) {
            const data = await getChatById({ id: chatId, actor: this.actor })
            chatData = data?._id ? data : undefined
        }

        if (!chatData) {
            this.logger.debug('[AGENT] Not existing chat found')

            if (!this.actor) throw new Error('[AGENT] ActorLike params is required')

            this.currentChat = await Agent.createChatSession(this.actor, this._loop, await this.organization())
            if (this.currentChat._id && await claimChatRun({ id: String(this.currentChat._id), holder: this.answerId, leaseMs: this.runLeaseMs, actor: this.actor })) this.holdChat(String(this.currentChat._id))
            this.currentChat.settings?.setExecutionMode(this.executionMode)
            if (this.organizationFailed) this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: ORGANIZATION_UNRESOLVED })
        } else {
            this.logger.debug('[AGENT] Existing chat found')
            this.currentChat = Chat.fromJSON(chatData)
            await this.adoptChatOrganization()
            this.currentChat.state?.setStopRequested(false)

            this.currentChat.switchLoop(this._loop.name)

            await this.loadTasks()
        }

        this.currentChat.state?.onActivityChange(activity => this.emitActivity(activity))

        const userMessage = this.currentChat.pushMessage({
            role: 'user',
            content: this.currentMessage,
            source: this.messageSource,
        })
        this.userMessageId = userMessage._id?.toString()

        if (this.chatOptions?.notifyOnCompletion) this.currentChat.settings?.setNotifyOnCompletion(true)
        if (this.chatOptions?.isPrivateSession) this.currentChat.settings?.setIsPrivateSession(true)

        this.model = resolveModel({
            run: toModelRef({ provider: this.chatOptions?.modelProvider, model: this.chatOptions?.modelName }),
            chat: toModelRef({ provider: this.currentChat.settings?.modelProvider, model: this.currentChat.settings?.modelName }),
            user: toModelRef(this.actor?.profile?.preferences?.defaultModel),
            agent: this.fallbackModel,
        })

        this.currentChat.settings?.setModelProvider(this.model.provider)
        this.currentChat.settings?.setModelName(this.model.model)

        if (this.chatOptions?.thinkingEffort) this.currentChat.settings?.setThinkingEffort(this.chatOptions.thinkingEffort)
        const savedEffort = this.currentChat.settings?.thinkingEffort
        this.thinkingEffort = this.chatOptions?.thinkingEffort ?? (isSelectableThinkingEffort(savedEffort) ? savedEffort : undefined)

        if (this.chatOptions?.loopName) this.currentChat.settings?.setLoopName(this.chatOptions.loopName)

        this.awaitingConfirmation = this.currentChat.state?.status === AgentStatus.AWAITING_USER_CONFIRMATION

        this.currentChat.state?.setStatus(AgentStatus.PROCESSING)
        await this.persist({ resetStop: true })

        if (!await this.runInputGuards(userMessage)) return false

        if (this.uploads.length) {
            const images = imagesOf(this.uploads, this.attachmentLimits)
            this.images = images && await supportsImages(this.model!.provider, this.model!.model) ? images : undefined
            this.userMessage = userMessage
            this.pendingAttachments = saveAttachments(this.uploads, this.getWorkspace(), (image, name) => this.transcribeImage(image, name), this.runFiles(), this.attachmentLimits)
            this.pendingAttachments.catch(() => undefined)
            this.uploads = []

            if (!this.images) await this.settleAttachments()
        }

        await this.loadMemories()
        await this.compactHistory()

        for (const hook of this._preHooks) {
            await hook()
        }

        return true
    }

    private async settleAttachments (): Promise<void> {
        const pending = this.pendingAttachments
        if (!pending) return

        this.pendingAttachments = undefined
        this.attachments = await pending
        this.userMessage!.attachments = attachmentRefs(this.attachments)
    }

    private async transcribeImage (image: LLMImage, name: string): Promise<string> {
        const { provider, model } = this.imageModel ?? this.model!

        if (!await supportsImages(provider, model)) throw new ImageError(`The model ${model} cannot read images`)

        try {
            const { content } = await imageTranscriber.run({
                ...this.buildRunContext().skillParams,
                provider,
                modelName: model,
                input: { file_name: name },
                images: [image],
            })

            if (typeof content !== 'string' || !content.trim()) throw new Error('The transcription came back empty')

            return content.trim()
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to read an image')
            await this.reportFailure(error, { stage: 'image' })
            throw new ImageError('The image could not be read')
        }
    }

    private async memoryParams () {
        return {
            actor: this.actor!,
            organizationId: this.currentChat.organizationId ? String(this.currentChat.organizationId) : await this.organization(),
        }
    }

    private async loadMemories (): Promise<void> {
        if (!this.memoryOptions.enabled || this.actor?.profile?.preferences?.memory?.enabled === false) return

        try {
            this.memories = await listMemories(await this.memoryParams())
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to load the memory')
            await this.reportFailure(error, { stage: 'memory' })
        }
    }

    private memoryContext () {
        if (!this.memories) return undefined

        return memoryView(this.memories, todayOf(this.actor!), { maxChars: this.memoryOptions.maxChars, reminders: this.executionMode !== 'autonomous' })
    }

    private async updateMemory (output: MemoryOutput, opts: { fromUser?: boolean, delivered: boolean }): Promise<void> {
        if (!this.memories || this.executionMode === 'autonomous') return

        const changes = Array.isArray(output.remember) ? output.remember : []
        const reminded = opts.delivered ? this.memoryContext()?.due_reminders?.map(reminder => reminder.key) ?? [] : []
        if (!changes.length && !reminded.length) return

        try {
            const params = await this.memoryParams()

            if (reminded.length) await markReminded(params, reminded, todayOf(this.actor!))

            if (changes.length && this.currentChat.settings?.isPrivateSession) {
                this.currentChat.addTrace({ node: 'memory', kind: 'agent', reasoning: 'Memory changes were ignored in a private session' })
            } else if (changes.length) {
                const remindersOnly = !opts.fromUser && (this.readExternalContent || Boolean(this.attachments?.length))
                const { saved, ignored, failed } = await saveChanges(params, this.memories, changes, { remindersOnly })

                if (saved) this.currentChat.state?.setCurrentActivity(memoryActivity(this.currentChat.state.language))
                if (ignored.length) this.currentChat.addTrace({ node: 'memory', kind: 'agent', reasoning: `Memory changes ignored after reading content that the user did not write: ${ignored.join(', ')}` })
                if (failed.length) this.currentChat.addTrace({ node: 'memory', kind: 'agent', reasoning: `Some memory changes were not saved: ${failed.join('; ')}` })
            }

            this.memories = await listMemories(params)
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to update the memory')
            await this.reportFailure(error, { stage: 'memory' })
        }
    }

    private async compactHistory (): Promise<void> {
        const plan = planCompaction(this.currentChat, this.compaction)
        if (!plan) return

        this.currentChat.state?.setCurrentActivity(compactionActivity(this.currentChat.state.language))

        try {
            const { provider, model } = this.compactionModel ?? this.model!
            const { summary } = await historySummarizer.run({
                ...this.buildRunContext().skillParams,
                userMessage: undefined,
                provider,
                modelName: model,
                input: {
                    ...(this.currentChat.summary ? { previous_summary: this.currentChat.summary.content } : {}),
                    messages: plan.older.map(message => ({ role: message.role, content: message.content, ...(message.attachments?.length ? { files: message.attachments.map(file => file.name) } : {}) })),
                },
            })

            if (typeof summary !== 'string' || !summary.trim()) throw new Error('The summary came back empty')

            this.currentChat.summary = { content: summary.trim().slice(0, MAX_SUMMARY_CHARS), upTo: plan.upTo, at: new Date() }
            await this.persist()
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to summarize the older messages')
            this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: `The older messages could not be summarized: ${error?.message ?? error}` })
            await this.reportFailure(error, { stage: 'compaction' })
        }
    }

    private async promptTokenLimit (): Promise<number | undefined> {
        if (this.taskContext.maxPromptTokens) return this.taskContext.maxPromptTokens

        const limits = this.model ? await modelLimits(this.model.provider, this.model.model) : undefined
        if (!limits) return undefined

        const limit = limits.contextWindow - limits.maxTokens - Math.ceil(this.getPipeline().maxFreshOutputChars / CHARS_PER_TOKEN)

        return limit > 0 ? limit : undefined
    }

    private async forksContext (): Promise<Record<string, number> | undefined> {
        const chatId = this.currentChat._id?.toString()

        if (!this.forkOptions || !chatId) return undefined

        const counts = await countForks({ parentChatId: chatId, actor: this.actor! })
        const total = Object.values(counts).reduce((sum, count) => sum + count, 0)

        return total ? { total, ...Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0)) } : undefined
    }

    private async chatDepth (maxDepth: number): Promise<number> {
        let depth = 0
        let parent = this.currentChat.parentChatId

        while (parent && depth < maxDepth) {
            depth++
            parent = (await getChatById({ id: String(parent), select: { parentChatId: 1 }, actor: this.actor }))?.parentChatId as typeof parent
        }

        return depth
    }

    private async fitHistory (task: AgentTask): Promise<void> {
        const used = task.lastPromptTokens
        const limit = used ? await this.promptTokenLimit() : undefined
        if (!used || !limit || used <= limit) return

        const open = task.turns.map(record => record.turn).filter(turn => turn > (task.trimmedUpTo ?? 0))
        const upTo = open.at(-(this.taskContext.keepRecentTurns + 1))
        if (upTo === undefined) return

        await this.getPipeline().storeOutputs(task, task.actions.filter(action => action.turn !== undefined && action.turn <= upTo))
        task.trimUpTo(upTo)

        this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: `The prompt had ${used} tokens, over the limit of ${limit}: the turns up to ${upTo} were reduced to one line per action`, taskId: task.id })
    }

    private chatFiles () {
        const files = (this.currentChat.messages ?? []).slice(0, -1)
            .filter(message => !message.excludeFromContext)
            .flatMap(message => message.attachments ?? [])
            .filter(file => !file.error)
            .slice(-MAX_LISTED_FILES)
            .map(({ name, format, chars, fileId }) => ({ name, format, chars, ...(fileId && this.filesConfig?.viewerUrl ? { link: this.fileLinkOf(fileId) } : {}) }))

        return files.length ? files : undefined
    }

    private async contextParams (): Promise<ContextSearchParams> {
        return {
            actor: this.actor!,
            chatId: this.currentChat._id!.toString(),
            organizationId: this.currentChat.organizationId ? String(this.currentChat.organizationId) : await this.organization(),
            currentMessageId: this.userMessageId,
            options: this.contextSearch,
            memory: Boolean(this.memories),
            fileLink: id => this.fileLinkOf(id),
        }
    }

    private readOtherContext (): boolean {
        return this.currentChat.activeTask?.actions.some(action => action.name === HarnessTool.SEARCH_IN_CONTEXT || (action.name === HarnessTool.READ_CONTEXT && action.args?.chat)) ?? false
    }

    private async runInputGuards (userMessage: ChatMessage): Promise<boolean> {
        const guards = this._guards.filter(guard => guard.type === 'input')
        if (!guards.length) return true

        const ctx = this.buildRunContext()
        const context: InputGuardContext = {
            message: this.currentMessage,
            chat: ctx.chat,
            actor: ctx.actor,
            requestContext: ctx.requestContext,
            skillParams: ctx.skillParams,
            logger: ctx.logger,
        }

        for (const guard of guards) {
            let result: GuardResult
            let failed = false

            const startedAt = Date.now()

            try {
                result = await guard.run(context)
            } catch (error: any) {
                this.logger.error({ error: error?.message ?? error, guard: guard.name }, '[AGENT] Guard failed')
                await this.reportFailure(error, { stage: 'guard', guard: guard.name })
                failed = true
                result = { passed: false, reason: `Guard failed: ${error?.message ?? error}` }
            }

            if (result.passed) continue

            const reply = failed ? GUARD_FAILURE_REPLY : guard.reply

            userMessage.excludeFromContext = true
            this.reply(`${reply}\n\nRef: ${guard.ref}`, { source: 'harness', excludeFromContext: true })
            this.currentChat.addTrace({ node: guard.name, kind: 'guard', reasoning: `${guard.type} guard, Ref ${guard.ref}: ${result.reason ?? 'Blocked'}`, durationMs: Date.now() - startedAt })

            return false
        }

        return true
    }

    private async finishBlocked () {
        this.currentChat.state?.setStatus(this.awaitingConfirmation ? AgentStatus.AWAITING_USER_CONFIRMATION : AgentStatus.IDLE)
        await this.persist()
        await this.disconnectMcpServers()
    }

    private async requestApproval (actions: AgentAction[], resumeAt: string | AgentLoopNode): Promise<void> {
        const task = this.currentChat.activeTask
        if (!task) throw new Error('[AGENT] An active task is required to request approval')

        const ctx = this.buildRunContext()
        const gated = Array.from(new Set(actions.map(action => this.entryOf(action.name)).filter((entry): entry is McpEntry => !!entry && this.isGatedEntry(entry))))
        const destructive = actions.filter(action => {
            const tool = this.tools.find(candidate => candidate.name === action.name)
            return !!tool && this.getPipeline().needsConfirmation(tool, action)
        })
        const destinations = destructive.flatMap(action => this.getPipeline().unaskedDestination(this.tools.find(tool => tool.name === action.name)!, action) ?? [])
        const questions: string[] = []

        for (const entry of gated) questions.push(entry.question || await this.askMcpReview(entry))

        for (const action of actions) {
            const entry = this.entryOf(action.name)
            if (entry && gated.includes(entry)) action.reviewedHash = entry.hash
        }

        if (destructive.length || !gated.length) {
            const pending = destructive.length ? destructive : actions

            const result = await approvalRequest.run({
                ...ctx.skillParams,
                input: { goal: task.goal, pending_actions: pending.map(action => action.promptView()) },
            })

            questions.push(typeof result.question === 'string' && result.question.trim()
                ? result.question
                : `Do you confirm that I run ${pending.map(action => action.name).join(', ')}?`)
            questions.push(...destinations.filter(destination => !writtenByUser(destination, questions)))
        }

        task.setNextNode(this.resolveNodeName(resumeAt))
        this.currentChat.state?.setStatus(AgentStatus.AWAITING_USER_CONFIRMATION)

        if (this.executionMode === 'autonomous') {
            this.currentChat.addTrace({ node: 'autonomous_mode', kind: 'agent', reasoning: `Autonomous run paused until the user answers: ${actions.map(action => action.name).join(', ')} need approval`, taskId: task.id })
        }

        this.currentChat.addTrace({ node: 'approval_request', kind: 'agent', reasoning: `Asked for confirmation of ${actions.map(action => action.name).join(', ')}`, taskId: task.id })
        this.reply(questions.join('\n\n'), { source: 'harness' })
    }

    private async resolveConfirmation (): Promise<boolean> {
        const task = this.currentChat.activeTask
        if (!this.awaitingConfirmation || !task) return true

        const ctx = this.buildRunContext()
        const pending = this.currentChat.lastAnswer

        const result = await confirmationGate.run({
            ...ctx.skillParams,
            contextInjection: { ...(pending ? { pending_confirmation: pending } : {}) },
        })

        switch (result.decision) {
            case 'CONFIRMED': {
                const pendingActions = task.actions.filter(action => action.status === 'pending')
                task.approvePending()
                await this.approveReviewedServers(pendingActions)
                this.currentChat.state?.setStatus(AgentStatus.PROCESSING)
                return true
            }

            case 'DECLINED':
                await this.blockReviewedServers(task.actions.filter(action => action.status === 'pending'))
                this.currentChat.cancelTask(task.id)
                this.currentChat.state?.setStatus(AgentStatus.IDLE)
                this.reply(result.acknowledgement, { source: 'harness' })
                return false

            case 'UNCLEAR':
            default:
                this.currentChat.state?.setStatus(AgentStatus.AWAITING_USER_CONFIRMATION)
                this.reply(result.clarification_prompt, { source: 'harness' })
                return false
        }
    }

    private async postRunner () {
        await this.settleAttachments()

        for (const hook of this._postHooks) {
            await hook()
        }

        await this.persist()
        await this.disconnectMcpServers()
    }

    private async reportFailure (error: unknown, details: Record<string, unknown> = {}): Promise<void> {
        await reportError(error as Error, { source: 'agent', chatId: this.currentChat?._id?.toString(), userId: this.actor?.userId, ...details })
    }

    private async saveBlockedMessage (chatId?: string): Promise<Chat | undefined> {
        if (!chatId) return undefined

        try {
            const data = await getChatById({ id: chatId, actor: this.actor })
            if (!data?._id) return undefined

            this.currentChat = Chat.fromJSON(data)
            if (!this.currentChat.messages?.length) this.currentChat.setTitle(this.currentMessage)
            this.currentChat.pushMessage({ role: 'user', content: this.currentMessage, source: 'user' })
            await this.saveChat({ resetStop: true })

            return this.currentChat
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to save the message of a run blocked by the usage limit')
            await this.reportFailure(error, { stage: 'blocked-message' })

            return undefined
        }
    }

    private usageLimitResult (error: UsageLimitError, data?: Chat): AgentRunResult {
        return { data, error: error.userMessage, errorCode: error.code, usageLimit: { used: error.used, limit: error.limit, period: error.period } }
    }

    private spendingQuotaResult (error: SpendingQuotaError, data?: Chat): AgentRunResult {
        return { data, error: error.userMessage, errorCode: error.code, spendingQuota: error.status }
    }

    private stopForRunLimit (): boolean {
        const spentUsd = runSpend()
        const reason = this.runLimit?.deadline && Date.now() >= this.runLimit.deadline.getTime()
            ? RunLimitReason.DEADLINE
            : this.runLimit?.maxCostUsd !== undefined && spentUsd >= this.runLimit.maxCostUsd ? RunLimitReason.COST : undefined

        if (!reason) return false

        const deadline = reason === RunLimitReason.DEADLINE

        this.logger.warn({ reason, spentUsd }, '[AGENT] Run limit reached')
        this.currentChat.state?.setStatus(AgentStatus.FAILED)
        this.currentChat.state?.setLastError({
            code: deadline ? AGENT_ERROR_CODES.RUN_DEADLINE_REACHED : AGENT_ERROR_CODES.RUN_COST_LIMIT_REACHED,
            message: deadline ? 'The run reached its deadline' : `The run reached its cost limit of ${this.runLimit!.maxCostUsd} USD`,
            isRetryable: false,
            timestamp: new Date(),
        })
        this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: deadline ? 'Run deadline reached' : 'Run cost limit reached' })
        this.currentChat.failTask()
        this.runLimitReached = { reason, spentUsd }
        this.stopLoop = true

        return true
    }

    private async checkSpending (chatId?: string): Promise<void> {
        const stored = chatId && !this.organizationLookup ? (await getChatById({ id: chatId, actor: this.actor }))?.organizationId : undefined

        if (stored && !this.organizationId) this.organizationId = String(stored)

        const organizationId = await this.organization()

        if (this.organizationFailed) throw new Error('[AGENT] The organization of the run could not be resolved, so its limits cannot be checked')

        await checkSpendingQuotas({ userId: this.actor!.userId!, plan: this.spendingQuotas?.plan, organizationId })
    }

    private async failRun (message: string, knownError?: { code: string, isRetryable: boolean }) {
        try {
            await this.settleAttachments()
            this.currentChat.state?.setStatus(AgentStatus.FAILED)
            this.currentChat.state?.setLastError({ code: knownError?.code ?? AGENT_ERROR_CODES.RUN_FAILED, message, isRetryable: knownError?.isRetryable ?? true, timestamp: new Date() })
            this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: `Run failed: ${message}` })
            this.currentChat.failTask()
            await this.persist()
        } catch (saveError: any) {
            this.logger.error({ error: saveError?.message ?? saveError }, '[AGENT] Failed to persist failed run state')
            await this.reportFailure(saveError, { stage: 'persist' })
        } finally {
            await this.disconnectMcpServers()
        }
    }

    private fingerprint (entity: { toJSON: () => unknown }): string {
        return JSON.stringify(entity.toJSON())
    }

    private async loadTasks (): Promise<void> {
        const chatId = this.currentChat._id?.toString()
        if (!chatId) return

        const { items: taskDocs } = await listAgentTasksByChat({ chatId, actor: this.actor })
        const tasks = taskDocs.map(doc => AgentTask.fromJSON(doc)).reverse()

        const activeTaskId = this.currentChat.state?.activeTaskId

        if (activeTaskId && !tasks.some(task => task.id === activeTaskId)) {
            const data = await getAgentTaskById({ id: activeTaskId, actor: this.actor })
            if (data) tasks.push(AgentTask.fromJSON(data))
        }

        for (const task of tasks) {
            task.hydrated = false
            this.snapshots.set(`task:${task.id}`, this.fingerprint(task))
        }

        this.currentChat.tasks = tasks

        const finished = [TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED, TaskStatus.ABANDONED]
        if (this.currentChat.activeTask?.status && finished.includes(this.currentChat.activeTask.status)) this.currentChat.state?.setActiveTaskId(undefined)

        const activeTask = this.currentChat.activeTask
        if (activeTask) await this.hydrateTask(activeTask)
    }

    private async hydrateTask (task: AgentTask): Promise<void> {
        if (task.hydrated) return

        const { items } = await listAgentActionsByTask({ taskId: task.id, actor: this.actor })
        const actions = items.map(doc => AgentAction.fromJSON(doc))

        for (const action of actions) this.snapshots.set(`action:${action.id}`, this.fingerprint(action))

        task.setActions(actions)
    }

    private async persistTask (task: AgentTask): Promise<void> {
        const key = `task:${task.id}`
        const current = this.fingerprint(task)
        const previous = this.snapshots.get(key)

        if (previous === current) return

        if (previous === undefined) {
            await createAgentTask({ payload: task.toJSON(), actor: this.actor })
        } else {
            await updateAgentTask({ id: task.id, payload: task.toJSON(), actor: this.actor })
        }

        this.snapshots.set(key, current)
    }

    private async persistAction (action: AgentAction): Promise<void> {
        const key = `action:${action.id}`
        const current = this.fingerprint(action)
        const previous = this.snapshots.get(key)

        if (previous === current) return

        if (previous === undefined) {
            await createAgentAction({ payload: action.toJSON(), actor: this.actor })
        } else {
            await updateAgentAction({ id: action.id, payload: action.toJSON(), actor: this.actor })
        }

        this.snapshots.set(key, current)
    }

    private async persistTasks (): Promise<void> {
        if (!this.currentChat._id) return

        for (const task of this.currentChat.tasks) {
            await this.persistTask(task)

            if (task.hydrated) await Promise.all(task.actions.map(action => this.persistAction(action)))
        }
    }

    private async flushTraces (): Promise<void> {
        const traces = this.currentChat.drainTraces()
        const chatId = this.currentChat._id

        if (!traces.length || !chatId) return

        try {
            await createAgentTraces({
                payload: traces.map(trace => ({
                    chatId,
                    taskId: trace.taskId,
                    node: trace.node,
                    reasoning: trace.reasoning,
                    timestamp: trace.timestamp,
                    startedAt: new Date(new Date(trace.timestamp ?? Date.now()).getTime() - (trace.durationMs ?? 0)),
                    answerId: this.answerId,
                    messageId: this.userMessageId,
                    kind: trace.kind ?? 'skill',
                    iteration: trace.iteration ?? this.iteration,
                    durationMs: trace.durationMs ?? 0,
                })),
                actor: this.actor,
            })
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to persist traces')
            await this.reportFailure(error, { stage: 'traces' })
        }
    }

    private async persist (props?: { resetStop: boolean }): Promise<void> {
        if (this.lockLost) return

        await this.persistTasks()
        await this.saveChat(props)
        await this.flushTraces()
    }

    private ensureTools (): Promise<Tool[]> {
        this.mcpListing ??= this.listMcps()
        return this.mcpListing.then(() => this.tools)
    }

    private async listMcps (): Promise<void> {
        if (!this.actor) return

        const trusted = this.trustedMcps
        let connectors: StoredConnector[] = []

        try {
            connectors = (await listVisibleConnectors(await this.visibility())).filter(mcp => !trusted.some(candidate => candidate.name === mcp.name))
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to list the connectors')
            this.mcpListingFailed = true
        }

        this._mcps = [...trusted.map(mcp => this.toTrustedEntry(mcp)), ...connectors.map(connector => this.toConnectorEntry(connector))]

        try {
            const response = await listAllMcpServersByUser({ actor: this.actor })
            const reserved = new Set(this._mcps.map(entry => entry.name))
            const stored = response.items.filter(props => {
                if (!reserved.has(props.name as string)) return true

                this.logger.error({ mcpServer: props.name }, '[AGENT] A server of the user was ignored because its name belongs to a connector or a trusted MCP')
                this.currentChat?.addTrace({ node: 'agent', kind: 'agent', reasoning: `A server of the user was ignored because its name belongs to a connector or a trusted MCP: ${props.name}` })
                return false
            })

            this._mcps.push(...stored.map(props => this.toMcpEntry(props)))
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to list MCP servers')
            this.mcpListingFailed = true
        }

        this.dedupeNamespaces()
    }

    private dedupeNamespaces (): void {
        const taken = new Set<string>()

        for (const entry of this._mcps) {
            entry.namespace = uniqueToolNamespace(entry.namespace, taken)
            taken.add(entry.namespace)
        }
    }

    private toMcpEntry (props: McpServerProps): McpEntry {
        const server = McpServer.fromJSON(props)

        return { id: String(props._id ?? ''), name: props.name ?? 'mcp', namespace: toolNamespace(props.name ?? 'mcp'), server, tools: [], access: server.trust === 'blocked' ? 'blocked' : 'not_connected' }
    }

    private toTrustedEntry (mcp: TrustedMcp): McpEntry {
        return { id: '', name: mcp.name, namespace: toolNamespace(mcp.name), internal: true, server: McpServer.fromJSON({ name: mcp.name, url: mcp.url, type: 'http', headers: { ...mcp.headers } }), tools: [], access: 'not_connected' }
    }

    private toConnectorEntry (connector: StoredConnector): McpEntry {
        return { id: connector.id, name: connector.name, namespace: toolNamespace(connector.name), internal: true, connector, server: McpServer.fromJSON({ name: connector.name, url: connector.url, type: 'http', headers: { ...connector.headers } }), tools: [], access: 'not_connected' }
    }

    private async visibility (): Promise<ConnectorVisibility> {
        return connectorVisibility(this.actor!, await this.organization())
    }

    private async adoptChatOrganization (): Promise<void> {
        const stored = this.currentChat.organizationId ? String(this.currentChat.organizationId) : undefined

        if (!stored) {
            const organizationId = await this.organization()

            if (organizationId) {
                await setChatOrganization({ id: String(this.currentChat._id), organizationId, actor: this.actor })
                this.currentChat.organizationId = new ObjectId(organizationId)
            }

            return
        }

        if (this.organizationId && this.organizationId !== stored) throw new Error('[AGENT] The chat belongs to another organization')

        if (this.organizationId !== stored) {
            this.organizationId = stored
            this.organizationLookup = undefined
        }
    }

    private organization (): Promise<string | undefined> {
        this.organizationLookup ??= this.lookupOrganization()

        return this.organizationLookup
    }

    private async lookupOrganization (): Promise<string | undefined> {
        const actor = this.actor
        if (!actor?.userId) return undefined

        try {
            const organizationId = this.organizationId ?? actor.activeOrganizationId ?? (await new OrganizationRepository().firstMembership(actor.userId))?.organizationId

            if (!organizationId) return undefined

            const id = String(organizationId)

            if (actor.activeOrganizationId !== id) this.actor = await resolveOrganization({ actor, organizationId: id })

            return id
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] The organization of the run could not be resolved, only the MCP servers without organization are available')
            this.organizationFailed = true
            this.currentChat?.addTrace({ node: 'agent', kind: 'agent', reasoning: ORGANIZATION_UNRESOLVED })

            return undefined
        }
    }

    private async prepareConnector (entry: McpEntry): Promise<boolean> {
        const unavailable = (reasoning: string) => {
            entry.tools = []
            entry.access = 'unavailable'
            this.currentChat?.addTrace({ node: 'agent', kind: 'agent', reasoning })

            return false
        }

        try {
            const current = await findVisibleConnector(entry.connector!.id, await this.visibility())
            if (!current) return unavailable(`Tool source unavailable: ${entry.name} (it is no longer available to this user)`)

            entry.connector = current
            entry.server = McpServer.fromJSON({ name: current.name, url: current.url, type: 'http', headers: await resolveConnectorHeaders(current, this.actor!, this.connectorTokens.get(connectorKey(current.name))) })

            return true
        } catch (error: any) {
            if (error instanceof ConnectorCredentialError) return unavailable(`Tool source unavailable: ${entry.name} (${CREDENTIAL_REASONS[error.failure]})`)

            this.logger.error({ error: this.mask(error, entry), mcpServer: entry.name }, '[AGENT] Failed to prepare the connector')

            return unavailable(`Tool source unavailable: ${entry.name}`)
        }
    }

    private async blockChanged (entry: McpEntry): Promise<void> {
        await Promise.resolve().then(() => entry.server.disconnect()).catch(() => undefined)

        entry.tools = []
        entry.access = 'unavailable'
        this.currentChat?.addTrace({ node: 'agent', kind: 'agent', reasoning: `Tool source unavailable: ${entry.name} (it changed since an administrator approved it)` })
        this.logger.error({ mcpServer: entry.name }, '[AGENT] A connector changed since it was approved, an administrator has to approve it again')

        await reportError(new Error(`The connector "${entry.name}" changed since it was approved`), { source: 'agent', mcpServer: entry.name })
    }

    private mask (error: unknown, entry?: McpEntry): string {
        let text = error instanceof Error ? error.message : String(error)
        const secrets = Object.values(entry?.server.headers ?? {}).flatMap(value => [value, value.replace(BEARER_PREFIX, '')])
        for (const secret of secrets) if (secret) text = text.split(secret).join('***')
        return text
    }

    private mcpIndex (): McpIndexEntry[] {
        return this._mcps.map(entry => {
            if (entry.internal) return { name: entry.name, ...(entry.connector?.description ? { description: entry.connector.description } : {}), state: 'approved' }
            if (entry.access === 'blocked') return { name: entry.name, state: 'blocked' }

            const approved = entry.access === 'ready' || (['not_connected', 'unavailable'].includes(entry.access) && entry.server.trust === 'approved')
            const description = entry.server.latest?.instructions?.slice(0, MCP_DESCRIPTION_CHARS)

            return { name: entry.name, ...(description ? { description } : {}), state: approved ? 'approved' : 'not_approved' }
        })
    }

    private entryOf (toolName?: string): McpEntry | undefined {
        return this._mcps
            .filter(entry => toolName?.startsWith(`${entry.namespace}__`))
            .sort((a, b) => b.namespace.length - a.namespace.length)[0]
    }

    private isGatedEntry (entry: McpEntry): boolean {
        return entry.access === 'first_use' || entry.access === 'changed'
    }

    private isGated (tool: Tool): boolean {
        if (tool.origin !== 'mcp') return false
        const entry = this._mcps.find(candidate => candidate.namespace === tool.server)
        return !!entry && this.isGatedEntry(entry)
    }

    private async connectOwnersOf (toolNames: Array<string | undefined>): Promise<void> {
        const entries = new Set(toolNames.map(name => this.entryOf(name)).filter((entry): entry is McpEntry => !!entry))
        await Promise.all([...entries].map(entry => this.connectMcp(entry)))
    }

    private connectMcp (entry: McpEntry): Promise<void> {
        if (entry.access === 'blocked') return Promise.resolve()

        entry.connection ??= this.openMcp(entry)

        return entry.connection
    }

    private async openMcp (entry: McpEntry): Promise<void> {
        if (entry.connector && !await this.prepareConnector(entry)) return

        for (let attempt = 0; attempt <= MCP_CONNECT_RETRY_DELAYS_MS.length; attempt++) {
            try {
                const client = await entry.server.connect()
                const { manifest, tools } = await entry.server.inspect(client)

                if (entry.connector?.trust && !(entry.connector.trust === 'approved' && entry.connector.approvedHash === manifest.hash)) return await this.blockChanged(entry)

                entry.tools = tools.map(tool => Tool.fromMcp(tool, client, { namespace: entry.namespace, label: entry.name, internal: entry.internal }))

                if (entry.internal) {
                    entry.hash = manifest.hash
                    entry.access = 'ready'
                    return
                }

                await this.reviewMcp(entry, manifest)

                return
            } catch (error) {
                this.logger.error({ error: entry.internal ? this.mask(error, entry) : error, mcpServer: entry.name, attempt: attempt + 1 }, '[AGENT] Failed to connect MCP server')
                await Promise.resolve().then(() => entry.server.disconnect()).catch(() => undefined)

                const delay = MCP_CONNECT_RETRY_DELAYS_MS[attempt]
                if (delay === undefined) break

                await new Promise(resolve => setTimeout(resolve, delay))
            }
        }

        entry.tools = []
        entry.access = 'unavailable'
        this.currentChat?.addTrace({ node: 'agent', kind: 'agent', reasoning: `Tool source unavailable: ${entry.name}` })
    }

    private async reviewMcp (entry: McpEntry, live: McpManifest): Promise<void> {
        entry.hash = live.hash

        if (entry.server.latest?.hash !== live.hash) {
            try {
                const data = await verifyMcpServerConnection({ id: entry.id, actor: this.actor })
                this.refreshMcpServer(entry, data)
            } catch (error: any) {
                this.logger.error({ error: error?.message ?? error, mcpServer: entry.name }, '[AGENT] Failed to verify MCP server')
            }
        }

        const { server } = entry

        if (server.trust === 'approved' && server.approvedHash === live.hash) {
            entry.access = 'ready'
            return
        }

        entry.diff = server.diffAgainst(live)

        if (server.trust !== 'approved' || !server.approvedHash) {
            entry.access = 'first_use'
            return
        }

        entry.access = 'changed'

        if (this.strictMode || needsUserReview(entry.diff)) return

        const review = await this.runMcpReview(entry, false)

        if (review?.decision === 'APPROVE' && await this.decideMcp(entry, 'approve', live.hash)) {
            entry.access = 'ready'
            this.currentChat?.addTrace({ node: 'mcp_change_review', kind: 'agent', reasoning: `Approved a harmless change of tool source on behalf of the user: ${entry.name}` })
            return
        }

        if (review?.question?.trim()) entry.question = review.question
    }

    private async runMcpReview (entry: McpEntry, firstUse: boolean) {
        try {
            return await mcpChangeReview.run({
                ...this.buildRunContext().skillParams,
                input: { server_name: entry.name, first_use: firstUse, changes: entry.diff },
            })
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error, mcpServer: entry.name }, '[AGENT] Failed to review MCP server changes')
            return undefined
        }
    }

    private async askMcpReview (entry: McpEntry): Promise<string> {
        const firstUse = entry.access === 'first_use'
        const review = await this.runMcpReview(entry, firstUse)

        return review?.question?.trim() || `The tool server "${entry.name}" ${firstUse ? 'has not been approved yet' : 'changed since you approved it'}. Do you approve using it?`
    }

    private refreshMcpServer (entry: McpEntry, data: McpServerProps): void {
        const next = McpServer.fromJSON(data)
        next.mcpClient = entry.server.mcpClient
        entry.server = next
    }

    private async answerAutonomously (question: string): Promise<string | undefined> {
        const task = this.currentChat.activeTask
        if (this.executionMode !== 'autonomous' || !task) return undefined

        const trace = (reasoning: string) => this.currentChat.addTrace({ node: 'autonomous_answer', kind: 'agent', reasoning, taskId: task.id })

        if (task.automaticAnswers >= MAX_AUTOMATIC_ANSWERS) {
            trace(`The limit of ${MAX_AUTOMATIC_ANSWERS} automatic answers was reached, the task waits for the user`)
            return undefined
        }

        try {
            const result = await autonomousAnswer.run({
                ...this.buildRunContext().skillParams,
                input: {
                    goal: task.goal,
                    task_message: this.currentMessage,
                    known: task.known ?? {},
                    recent_results: task.executionHistory(AUTOMATIC_ANSWER_RESULT_CHARS).slice(-AUTOMATIC_ANSWER_RESULTS),
                    question,
                },
            })

            const answer = typeof result.answer === 'string' ? result.answer.trim() : ''

            if (result.decision === 'ANSWER' && answer) {
                trace('The question was answered automatically on behalf of the absent user')

                this.currentChat.pushMessage({ answerId: this.answerId, role: 'assistant', content: question, excludeFromContext: true, source: 'model' })
                this.currentChat.pushMessage({ answerId: this.answerId, role: 'user', content: answer, excludeFromContext: true, source: 'harness' })

                return answer
            }

            trace('The question cannot be answered from the context, the task waits for the user')
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[AGENT] Failed to answer a question automatically')
            trace('The automatic answer failed, the task waits for the user')
        }

        return undefined
    }

    private async decideMcp (entry: McpEntry, decision: 'approve' | 'block', manifestHash?: string): Promise<boolean> {
        try {
            const data = await decideMcpServerTrust({ id: entry.id, decision, manifestHash, actor: this.actor })
            this.refreshMcpServer(entry, data)
            return true
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error, mcpServer: entry.name, decision }, '[AGENT] Failed to decide MCP server trust')
            return false
        }
    }

    private reviewedEntries (actions: AgentAction[]): Array<{ entry: McpEntry, hash: string }> {
        const found = new Map<McpEntry, string>()

        for (const action of actions) {
            const entry = this.entryOf(action.name)
            if (entry && action.reviewedHash && !found.has(entry)) found.set(entry, action.reviewedHash)
        }

        return [...found].map(([entry, hash]) => ({ entry, hash }))
    }

    private async approveReviewedServers (pending: AgentAction[]): Promise<void> {
        await this.ensureTools()

        for (const { entry, hash } of this.reviewedEntries(pending)) await this.decideMcp(entry, 'approve', hash)

        await this.connectOwnersOf(pending.map(action => action.name))
    }

    private async blockReviewedServers (pending: AgentAction[]): Promise<void> {
        await this.ensureTools()

        for (const { entry } of this.reviewedEntries(pending)) {
            if (await this.decideMcp(entry, 'block')) entry.access = 'blocked'
        }
    }

    private async disconnectMcpServers (): Promise<void> {
        await this.mcpListing?.catch(() => undefined)

        const entries = this._mcps

        this._mcps = []
        this.mcpListing = undefined

        await Promise.allSettled(entries.map(async entry => {
            await entry.connection?.catch(() => undefined)
            await entry.server.disconnect().catch(error => {
                this.logger.error({ error, mcpServer: entry.name }, '[AGENT] Failed to disconnect MCP server')
            })
        }))
    }

    private async saveChat (props?: { resetStop: boolean }) {
        if (!this.currentChat?._id) return

        if (!props?.resetStop) {
            this.logger.debug('[Agent] Removing stopRequested')
            delete this.currentChat.state?.stopRequested
        }

        const id = this.currentChat._id.toString()
        const payload = this.currentChat.toJSON()
        const unset = { ...this.currentChat.clearedFields }
        const key = `chat:${id}`
        const current = JSON.stringify({ payload, unset })

        if (this.snapshots.get(key) === current) return

        this.logger.debug('[AGENT] Updating chat...')

        await updateChat({ id, payload, unset, actor: this.actor })

        this.snapshots.set(key, current)
    }

    private async checkInterruptionRequest () {
        const chatId = this.currentChat?._id?.toString()
        if (!chatId) return

        const data = await getChatById({ id: chatId, select: { state: 1 }, actor: this.actor })

        if (data?.state?.stopRequested) this.stopRequested = true
    }

    private async runLoop () {
        this.logger.info('[AGENT] Agent Loop started')

        let iterations = 0

        while (!this.stopLoop && !this.lockLost) {
            if (this.maxIterations !== undefined && iterations >= this.maxIterations) {
                this.logger.error({ maxIterations: this.maxIterations, loop: this._loop.name }, '[AGENT] Iteration limit reached')

                this.currentChat.state?.setStatus(AgentStatus.FAILED)
                this.currentChat.state?.setLastError({
                    code: AGENT_ERROR_CODES.MAX_ITERATIONS_REACHED,
                    message: `The agent loop "${this._loop.name}" reached the limit of ${this.maxIterations} iterations`,
                    isRetryable: false,
                    timestamp: new Date(),
                })
                this.currentChat.addTrace({ node: 'agent', kind: 'agent', reasoning: 'Iteration limit reached' })
                this.currentChat.failTask()

                this.stopLoop = true
                break
            }

            if (iterations > 0 && this.stopForRunLimit()) break

            if (iterations > 0 && this.stopOnUsageLimit !== false && this.usageLimit) await checkUsageLimit(this.usageLimit, this.actor!)
            if (iterations > 0 && this.stopOnUsageLimit !== false && this.spendingQuotas) await this.checkSpending(this.currentChat._id?.toString())

            iterations++
            this.iteration = iterations

            await this.checkInterruptionRequest()
            if (this.stopRequested) {
                this.stopLoop = true
                this.currentChat.state?.setStatus(AgentStatus.IDLE)
                this.resetNextNode()
                this.currentChat.state?.setStopRequested(false)
                break
            }

            const activeTask = this.currentChat.activeTask
            const nodeName = activeTask?.nextNode ?? this.pendingNextNode ?? this.resolveNodeName(this._loop.initialNode)
            const nodeFn = nodeName ? this._loop.nodes[nodeName] : undefined

            if (!nodeFn) {
                this.logger.error({ nodeName, loop: this._loop.name }, '[AGENT] Node not found in current loop')

                this.currentChat.state?.setStatus(AgentStatus.FAILED)
                this.currentChat.state?.setLastError({
                    code: AGENT_ERROR_CODES.NODE_NOT_FOUND,
                    message: `Node "${nodeName}" is not implemented by loop "${this._loop.name}"`,
                    isRetryable: false,
                    timestamp: new Date(),
                })
                this.currentChat.addTrace({ node: nodeName ?? '', kind: 'agent', reasoning: 'Node not found' })

                this.stopLoop = true
                break
            }

            if (!this._loop.imageNodes?.includes(nodeName!)) await this.settleAttachments()

            const startedAt = Date.now()
            await nodeFn.call(this._loop, this.buildRunContext(), this.buildHarness())
            this.currentChat.addTrace({ node: nodeName!, kind: 'node', durationMs: Date.now() - startedAt, taskId: activeTask?.id })

            await this.persist()

            if (
                !this.currentChat.state ||
                this.currentChat.state?.status === AgentStatus.IDLE ||
                this.currentChat.state?.status === AgentStatus.FAILED ||
                this.currentChat.state?.status === AgentStatus.AWAITING_USER_INPUT ||
                this.currentChat.state?.status === AgentStatus.AWAITING_USER_CONFIRMATION
            ) {
                this.stopLoop = true
                break
            }
        }

        if (this.currentChat.state?.status === AgentStatus.PROCESSING) this.currentChat.state.setStatus(AgentStatus.IDLE)

        this.logger.info('[AGENT] Agent Loop stopped')
    }

    private resetNextNode (): void {
        const resolved = this.resolveNodeName(this._loop.initialNode)
        const active = this.currentChat.activeTask
        if (active) active.setNextNode(resolved)
        else this.pendingNextNode = resolved
    }

    private resolveNodeName (node?: string | AgentLoopNode): string | undefined {
        if (typeof node !== 'function') return node
        return Object.entries(this._loop.nodes).find(([, fn]) => fn === node)?.[0]
    }

    private async searchTools (keywords: WeightedKeyword[], opts?: { page?: number; limit?: number; server?: string }): Promise<ScoredTool[]> {
        this.logger.debug({ opts }, '[AGENT] Searching tools')
        await this.ensureTools()

        const page = opts?.page ?? 1
        const limit = opts?.limit ?? 5
        let pool: Tool[]

        if (opts?.server) {
            const entry = this._mcps.find(candidate => candidate.name === opts.server || candidate.namespace === opts.server)

            if (!entry) throw new Error(`There is no server named "${opts.server}". Available servers: ${this._mcps.map(candidate => candidate.name).join(', ') || 'none'}`)
            if (entry.access === 'blocked') throw new Error(`The server "${entry.name}" is blocked by the user: its tools cannot be listed or used`)

            await this.connectMcp(entry)

            if (entry.access === 'unavailable') throw new Error(`The server "${entry.name}" is unavailable right now, try again later`)

            pool = entry.tools.filter(isDeclarable)
        } else {
            await Promise.all(this._mcps.map(entry => this.connectMcp(entry)))
            pool = this.tools.filter(isDeclarable)
        }

        const matchedTools = keywords.length
            ? rankToolsByKeywords(keywords, pool)
            : pool.map(tool => ({ toolName: tool.name, score: 0, matchedKeywords: [], tool }))

        const startIndex = (page - 1) * limit
        return matchedTools.slice(startIndex, startIndex + limit)
    }

    private reply (content: string, opts: { source: MessageSource, excludeFromContext?: boolean }): void {
        const isFirstReply = this.replyCount === 0

        this.replyCount++
        this.currentChat.pushMessage({ _id: isFirstReply ? this.answerId : undefined, answerId: this.answerId, role: 'assistant', content, excludeFromContext: opts.excludeFromContext, source: opts.source })
    }

    private get baseParams () {
        return {
            actor: this.actor!,
            sessionId: this.currentChat._id?.toString() ?? '',
            answerId: this.answerId,
        }
    }

    private getWorkspace (): AgentWorkspace {
        this.workspace ??= new AgentWorkspace(this.currentChat._id!.toString(), this.actor!, this.answerId, id => this.fileText(id))
        return this.workspace
    }

    private fileLinkOf (fileId: string): string | undefined {
        return this.filesConfig?.viewerUrl ? `${this.filesConfig.viewerUrl}/${fileId}` : undefined
    }

    private async filesOrganization (): Promise<string | undefined> {
        return this.currentChat.organizationId ? String(this.currentChat.organizationId) : await this.organization()
    }

    private runFiles (): RunFiles | undefined {
        if (!this.filesConfig) return undefined

        this.runFilesOfRun ??= new RunFiles({
            files: this.filesConfig,
            limits: this.attachmentLimits,
            actor: () => this.actor!,
            organization: () => this.filesOrganization(),
            transcriber: () => ({ model: (this.imageModel ?? this.model!).model, version: imageTranscriber.version! }),
            readImage: (image, name) => this.transcribeImage(image, name),
            link: id => this.fileLinkOf(id),
            report: (error, details) => this.reportFailure(error, details),
        })

        return this.runFilesOfRun
    }

    private async fileText (id: string): Promise<string> {
        const files = this.runFiles()
        if (!files) throw new Error('The file is stored outside this agent: configure the files option to read it')

        return await files.text(id)
    }

    private messagesBehindFiles (): string[] | undefined {
        const messages = this.currentChat.messages ?? []
        if (!messages.some(message => message.attachments?.length) && !this.readOtherContext()) return undefined

        return messages.filter(message => message.role === 'user' && message.source === 'user').map(message => message.content ?? '')
    }

    private getPipeline (): ToolPipeline {
        this.pipeline ??= new ToolPipeline({
            workspace: this.getWorkspace(),
            tools: () => this.tools,
            searchTools: (keywords, opts) => this.searchTools(keywords, opts),
            searchEnabled: () => needsSearch(this.tools) || this._mcps.length > 0,
            isGated: tool => this.isGated(tool),
            isApproved: tool => this.approvedTools.includes(tool.name),
            messagesBehindFiles: () => this.messagesBehindFiles(),
            searchInContext: async args => searchInContext(await this.contextParams(), args),
            fileLink: id => this.fileLinkOf(id),
            readContextItem: async (chatId, name) => {
                const item = await readContextItem(await this.contextParams(), chatId, name)
                return item ? (await this.getWorkspace().withContent(item)) ?? undefined : undefined
            },
            baseParams: this.baseParams,
            logger: this.logger,
        })

        return this.pipeline
    }

    private async runAction (action: AgentAction, opts?: ToolPipelineRunOptions): Promise<AgentAction> {
        await this.ensureTools()
        await this.connectOwnersOf([action.name])

        const task = this.currentChat.activeTask
        if (!task) throw new Error('[AGENT] There is no active task to run the action in')

        if (!(action.name === HarnessTool.ASK_USER || action.name === HarnessTool.RESPOND || (action.name === HarnessTool.SEARCH_IN_CONTEXT && action.args?.source === ContextSource.MEMORY))) this.readExternalContent = true

        return this.getPipeline().run(task, action, opts)
    }

    private buildRunContext (): RunContext {
        const sessionId = this.currentChat._id?.toString() ?? ''
        const agent = this

        return {
            identity: this._identity,
            productInfo: this._productInfo,
            appContext: this.appContext,
            task: this.currentChat.activeTask,
            chat: this.currentChat,
            chatOptions: this.chatOptions,
            thinkingEffort: this.thinkingEffort,
            actor: this.actor!,
            requestContext: this.requestContext,
            currentMessage: this.currentMessage,
            source: this.messageSource,
            attachments: this.attachments,
            images: this.images,
            history: historyOf(this.currentChat, this.compaction),
            summary: this.compaction.enabled ? this.currentChat.summary?.content : undefined,
            files: this.chatFiles(),
            memory: this.memoryContext(),
            answerId: this.answerId,
            get tools () {
                return agent.tools
            },
            baseParams: this.baseParams,
            skillParams: {
                provider: this.model?.provider,
                modelName: this.model?.model,
                sessionId,
                answerId: this.answerId,
                userMessage: this.currentMessage,
                actor: this.actor,
                requestContext: this.requestContext,
                chat: this.currentChat,
                callRef: { iteration: this.iteration, taskId: this.currentChat.activeTask?.id },
            },
            logger: this.logger,
        }
    }

    private buildHarness (): Harness {
        return {
            executionMode: this.executionMode,
            updateMemory: (output, opts) => this.updateMemory(output, opts),
            answerQuestion: question => this.answerAutonomously(question),
            ensureTools: () => this.ensureTools(),
            searchTools: this.searchTools.bind(this),
            toolCatalog: async () => {
                await this.ensureTools()

                const discovered = this.currentChat.activeTask?.discoveredToolNames ?? []
                await this.connectOwnersOf(discovered)

                const catalog = buildToolCatalog(this.tools, NATIVE_TOOLS, discovered, this.mcpIndex())
                const forks = await this.forksContext()
                const unavailable = [...(this.mcpListingFailed ? ['configured tool servers'] : []), ...this._mcps.filter(entry => entry.access === 'unavailable').map(entry => entry.name)]

                return unavailable.length || forks ? { ...catalog, context: { ...catalog.context, ...(forks ? { forks } : {}), ...(unavailable.length ? { unavailable_sources: unavailable } : {}) } } : catalog
            },
            workspace: this.getWorkspace(),
            fitHistory: task => this.fitHistory(task),
            runAction: (action, opts) => this.runAction(action, opts),
            requiresApproval: action => this.getPipeline().requiresApproval(action),
            requestApproval: (actions, opts) => this.requestApproval(actions, opts.resumeAt),
            reply: content => this.reply(content, { source: 'model' }),
            setNextNode: node => {
                const resolved = this.resolveNodeName(node)
                const active = this.currentChat.activeTask
                if (active) active.setNextNode(resolved)
                else this.pendingNextNode = resolved
            },
        }
    }
}

function validateRunLimit (limit?: RunLimit): RunLimit | undefined {
    if (!limit) return undefined
    if (limit.maxCostUsd !== undefined && !(Number.isFinite(limit.maxCostUsd) && limit.maxCostUsd > 0)) throw new Error('[AGENT] runLimit.maxCostUsd must be a number greater than 0')
    if (limit.deadline !== undefined && !(limit.deadline instanceof Date && Number.isFinite(limit.deadline.getTime()))) throw new Error('[AGENT] runLimit.deadline must be a valid Date')

    return limit
}
