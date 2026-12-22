import { extractJSON } from '@common/helpers'
import { LLMClient } from '@clients/llm/llm-client'
import { LLMCallRef, LLMImage, LLMMessage, LLMToolDefinition, ThinkingEffort } from '@clients/llm/llm-types'
import { LLMRequestRefs, saveRequestSnapshots } from '@services/llmcalls/utils/save-request'
import { ActorLike, RequestContext, Logger } from 'nanosaas/common'
import type { Chat } from '@services/chats/entities/chat.entity'
import { buildRuntimeContext } from './runtime-context'
import { SkillMode, DEFAULT_SKILL_MODE, buildModeCall, readModeResponse } from './call-modes'

export { SkillMode, DEFAULT_SKILL_MODE } from './call-modes'

const RAW_RESPONSE_CHARS = 300
const DEFAULT_THINKING_EFFORT: ThinkingEffort = 'low'
const RESERVED_CONTEXT_KEYS = ['tools', 'mode', 'history', 'chatHistory']

export interface SkillProps {
    name: string
    version?: string
    description?: string
    temperature?: number
    /** How much the model thinks before it answers: `off`, `low`, `medium` or `high`. When it is left out, it is `low`. */
    thinking?: ThinkingEffort
    systemInstructions: Record<string, any>
    systemRole?: boolean
    /** Default mode of this skill. Defaults to `plain_chat`. See {@link SkillMode} before changing it. */
    mode?: SkillMode
}

export interface ChatTurn {
    role: 'user' | 'assistant'
    content: string
}

export interface SkillRunOptions<TInput = Record<string, any>> {
    provider?: string
    modelName?: string
    sessionId: string
    answerId: string
    userMessage?: string // cuando es una skill tipo extracción o planner no tiene userMessage
    actor?: ActorLike
    requestContext?: RequestContext
    contextInjection?: Record<string, any>
    input?: TInput
    chat?: Chat
    history?: LLMMessage[]
    chatHistory?: ChatTurn[]
    tools?: LLMToolDefinition[]
    /** Images sent with the last user message of the call. */
    images?: LLMImage[]
    /**
     * How the model is called when `tools` is given. Defaults to the mode of the skill, which defaults to `plain_chat`.
     * Do not set `legacy_tools_off` unless you know exactly what you are doing: it scored 0 to 30% in the evals. See {@link SkillMode}.
     */
    mode?: SkillMode
    /** Thinking effort for this call. It replaces the one of the skill. */
    thinking?: ThinkingEffort
    /** Where the call happens, saved with the LLM call. With a `turn`, the prompt and the tool list are also saved once. */
    callRef?: LLMCallRef
}

export interface SkillCallInfo {
    skill: string
    skillVersion?: string
    mode: SkillMode
    model?: string
    provider?: string
    blocks: number
    promptTokens?: number
    rawText?: string
    temperature?: number
    thinking?: ThinkingEffort
    request?: LLMRequestRefs
}

export class Skill<TResponse = Record<string, any>> {
    readonly name: string
    readonly version?: string
    readonly description?: string
    readonly temperature?: number
    readonly thinking: ThinkingEffort
    readonly systemInstructions: Record<string, any>
    readonly systemRole: boolean
    readonly mode: SkillMode

    constructor (props: SkillProps) {
        this.name = props.name
        this.version = props.version
        this.description = props.description
        this.temperature = props.temperature
        this.thinking = props.thinking ?? DEFAULT_THINKING_EFFORT
        this.systemInstructions = props.systemInstructions
        this.systemRole = props.systemRole ?? true
        this.mode = props.mode ?? DEFAULT_SKILL_MODE
    }

    async run (options: SkillRunOptions): Promise<TResponse & { responseId: string, costInUsd: number, opening?: string, callInfo: SkillCallInfo }> {
        const { provider, modelName, sessionId, answerId, userMessage, actor, requestContext, contextInjection = {}, input = {}, chat, history = [], chatHistory = [], tools, mode = this.mode, thinking = this.thinking, callRef, images } = options
        const startedAt = Date.now()

        const misplaced = RESERVED_CONTEXT_KEYS.filter(key => key in contextInjection)
        if (misplaced.length) throw new Error(`[SKILL:${this.name}] ${misplaced.join(', ')} must be passed as run options, not inside contextInjection`)
        if (history.length && chatHistory.length) throw new Error(`[SKILL:${this.name}] history and chatHistory cannot be used together`)

        try {
            const llmClient = new LLMClient()

            const context = {
                ...buildRuntimeContext({ actor, requestContext, chat }),
                ...contextInjection,
            }

            const inputPayload = {
                ...(userMessage ? { user_message: userMessage } : {}),
                ...input,
            }

            const continuing = history.length > 0

            const opening = continuing ? undefined : JSON.stringify(this.systemRole
                ? { CONTEXT: context, INPUT: inputPayload }
                : { SYSTEM_INSTRUCTIONS: { ...this.systemInstructions }, CONTEXT: context, INPUT: inputPayload })

            const conversation: LLMMessage[] = continuing
                ? history
                : [...chatHistory.map(turn => ({ role: turn.role, content: turn.content }) as LLMMessage), { role: 'user', content: opening! }]

            if (images?.length) {
                const last = conversation[conversation.length - 1]
                if (last.role === 'user') conversation[conversation.length - 1] = { ...last, images }
            }

            const call = buildModeCall({ mode, skill: this.name, systemInstructions: this.systemInstructions, systemRole: this.systemRole, conversation, tools })

            const request = callRef?.turn ? await saveRequestSnapshots(call) : undefined

            const response = await llmClient.chat({
                callRef,
                provider,
                modelName,
                sessionId,
                answerId,
                origin: this.name,
                actor,
                messages: call.messages,
                tools: call.tools,
                toolChoice: call.toolChoice,
                temperature: this.temperature ?? 0.7,
                thinking,
            })

            const reading = readModeResponse(mode, this.name, response, { expectActions: Boolean(tools?.length) })

            if (reading.blocks > 1) {
                const note = `The model sent ${reading.blocks} text blocks; block ${reading.chosen + 1} was used and the rest were discarded`
                new Logger().warn({ skill: this.name, model: response.model, blocks: reading.blocks, chosen: reading.chosen }, `[SKILL:${this.name}] ${note}`)
                chat?.addTrace({ node: this.name, reasoning: note })
            }

            const parsed = this.parseJsonResponse<TResponse>(reading.text)
            const rawText = Object.keys(parsed as object).length === 0 && reading.text.trim() ? reading.text.trim().slice(0, RAW_RESPONSE_CHARS) : undefined

            const promptTokens = (response.usage?.input ?? 0) + (response.usage?.cacheRead ?? 0) + (response.usage?.cacheWrite ?? 0)

            const result = {
                ...parsed,
                responseId: response.responseId ?? '',
                costInUsd: response.usage.costInUsd,
                ...(opening ? { opening } : {}),
                callInfo: { skill: this.name, skillVersion: this.version, mode, model: response.model, provider: response.provider ?? provider, blocks: reading.blocks, ...(promptTokens ? { promptTokens } : {}), temperature: this.temperature ?? 0.7, thinking, ...(request ? { request } : {}), ...(rawText ? { rawText } : {}) },
            }

            const reasoning = (result as any)?.reasoning

            chat?.addTrace({ node: this.name, reasoning, durationMs: Date.now() - startedAt })

            return result
        } catch (error: any) {
            chat?.addTrace({ node: this.name, reasoning: `Failed: ${error?.message ?? error}`, durationMs: Date.now() - startedAt })
            throw error
        }
    }

    private parseJsonResponse<T> (text?: string): T {
        if (!text) throw new Error('LLM response text is empty or invalid')

        const content = extractJSON(text)
        if (!content) throw new Error('Failed to extract JSON from LLM response')

        return content as T
    }
}
