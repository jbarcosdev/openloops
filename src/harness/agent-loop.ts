import type { ChatMessage, ChatAttachment } from '@services/chats/entities/chat-message.entity'
import { ActorLike, RequestContext, Logger } from 'nanosaas/common'
import { Chat } from '@services/chats/entities/chat.entity'
import { ChatSettingsProps, ExecutionMode } from '@services/chats/entities/chat-settings.entity'
import { AgentTask } from '@services/tasks/entities/agent-task.entity'
import { AgentAction } from '@services/tasks/entities/agent-action.entity'
import { Tool, BaseParams } from '@tools/tool'
import { SkillRunOptions } from '@skills/skill'
import { WeightedKeyword, ScoredTool } from './utils/rank-tools-by-keywords'
import type { ToolCatalog } from './tool-catalog'
import { Workspace } from './workspace'
import type { AttachmentView } from './attachments'
import type { LLMImage, SelectableThinkingEffort } from '@clients/llm/llm-types'
import type { MemoryOutput, MemoryView } from './memory'
import { ToolPipelineRunOptions } from './tool-pipeline'

export interface RunContext {
    identity?: AgentIdentity
    productInfo?: AgentProductInfo
    appContext?: string
    task?: AgentTask
    chat: Chat
    chatOptions?: ChatSettingsProps
    thinkingEffort?: SelectableThinkingEffort
    actor: ActorLike
    requestContext?: RequestContext
    currentMessage: string
    source: 'user' | 'fork'
    attachments?: AttachmentView[]
    images?: LLMImage[]
    history?: ChatMessage[]
    summary?: string
    files?: (ChatAttachment & { link?: string })[]
    memory?: MemoryView
    answerId: string
    tools: Tool[]
    baseParams: BaseParams
    skillParams: Pick<SkillRunOptions, 'provider' | 'modelName' | 'sessionId' | 'answerId' | 'userMessage' | 'actor' | 'requestContext' | 'chat' | 'callRef'>
    logger: Logger
}

export interface Harness {
    executionMode: ExecutionMode
    updateMemory: (output: MemoryOutput, opts: { fromUser?: boolean, delivered: boolean }) => Promise<void>
    answerQuestion: (question: string) => Promise<string | undefined>
    ensureTools: () => Promise<Tool[]>
    searchTools: (keywords: WeightedKeyword[], opts?: { page?: number; limit?: number; server?: string }) => Promise<ScoredTool[]>
    toolCatalog: () => Promise<ToolCatalog>
    workspace: Workspace
    fitHistory: (task: AgentTask) => Promise<void>
    runAction: (action: AgentAction, opts?: ToolPipelineRunOptions) => Promise<AgentAction>
    requiresApproval: (action: AgentAction) => boolean
    requestApproval: (actions: AgentAction[], opts: { resumeAt: string | AgentLoopNode }) => Promise<void>
    reply: (content: string) => void
    setNextNode: (node?: string | AgentLoopNode) => void
}

export interface AgentIdentity {
    name?: string
    gender?: string
    role?: string
}

export interface AgentProductInfo {
    name?: string
    company?: string
    about?: string
}

export type AgentLoopNode = (ctx: RunContext, harness: Harness) => Promise<void>

export interface Author {
    name: string
    email: string
    website?: string
}

export abstract class AgentLoop {
    abstract get initialNode (): string | AgentLoopNode

    abstract get nodes (): Record<string, AgentLoopNode>

    abstract get name (): string

    abstract get version (): string

    abstract get author (): Author

    /** Nodes that read `ctx.images` themselves. Before any other node the harness waits for the text of the images. */
    get imageNodes (): string[] {
        return []
    }
}
