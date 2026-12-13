import type { ActorLike } from 'nanosaas/common'

export interface LLMToolCall {
    id: string
    name: string
    arguments: Record<string, any>
}

export interface LLMToolDefinition {
    name: string
    description: string
    parameters: Record<string, any>
    strict?: boolean
}

export enum ImageMimeType {
    PNG = 'image/png',
    JPEG = 'image/jpeg',
    GIF = 'image/gif',
    WEBP = 'image/webp',
}

export interface LLMImage {
    data: string
    mimeType: ImageMimeType
}

export type LLMMessage =
    | { role: 'system'; content: string }
    | { role: 'user'; content: string; images?: LLMImage[] }
    | { role: 'assistant'; content: string; toolCalls?: LLMToolCall[]; native?: unknown }
    | { role: 'tool'; toolCallId: string; toolName: string; content: string; isError?: boolean }

export type LLMStopReason = 'stop' | 'length' | 'tool_use' | 'error' | 'aborted'

export interface LLMUsage {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    totalTokens: number
    costInUsd: number
}

export interface LLMResponse {
    text: string
    textBlocks?: string[]
    provider?: string
    toolCalls: LLMToolCall[]
    stopReason: LLMStopReason
    usage: LLMUsage
    responseId?: string
    model?: string
    errorMessage?: string
    native?: unknown
}

export type LLMToolChoice = 'auto' | 'none' | 'required'

export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high'

export const SELECTABLE_THINKING_EFFORTS = ['low', 'medium', 'high'] as const

export type SelectableThinkingEffort = typeof SELECTABLE_THINKING_EFFORTS[number]

export const isSelectableThinkingEffort = (value: unknown): value is SelectableThinkingEffort => SELECTABLE_THINKING_EFFORTS.includes(value as SelectableThinkingEffort)

export interface LLMCallRef {
    taskId?: string
    turn?: number
    iteration?: number
}

export interface LLMChatParams {
    callRef?: LLMCallRef
    origin: string
    sessionId: string
    answerId: string
    actor?: ActorLike
    messages: LLMMessage[]
    tools?: LLMToolDefinition[]
    toolChoice?: LLMToolChoice
    provider?: string
    modelName?: string
    temperature?: number
    thinking?: ThinkingEffort
}
