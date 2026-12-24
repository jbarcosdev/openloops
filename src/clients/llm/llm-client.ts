import type {
    KnownProvider,
    Message,
    AssistantMessage,
    Context
} from '@earendil-works/pi-ai'

import { secretManager, ActorLike, Logger } from 'nanosaas/common'
import { numberSetting } from '@common/utils/number-setting'
import { extractJSON } from '@common/helpers'
import { createLLMCall } from '@services/llmcalls'
import { LLMCallStatus } from '@services/llmcalls/entities/llmcall.entity'
import { LLMCallRef, LLMChatParams, LLMResponse } from './llm-types'
import { toPiContext, fromPiMessage } from './pi-ai-adapter'
import { resolveModel, toModelRef } from './model-resolution'
import { omitsTemperature } from './sampling-rules'
import { modelRequestTransform } from './request-transform'
import { addRunSpend } from '@services/llmcalls/utils/run-spend'
import { LLMError, retryDelayMs, rejectsSamplingParameter } from './llm-error'

const DEFAULT_TEMPERATURE = 0.7
const MAX_RETRIES = 4
const MAX_RATE_LIMIT_WAITS = 2
const DEFAULT_CALL_TIMEOUT_MS = 60000
const MAX_TIMEOUT_RETRIES = 2
const HIGH_THINKING_TIMEOUT_FACTOR = 2
const ERROR_CHARS = 1000

const REQUIRED_TOOL_CHOICE: Record<string, string> = {
    'anthropic-messages': 'any',
    'bedrock-converse-stream': 'any',
    'google-generative-ai': 'any',
    'google-vertex': 'any',
    'mistral-conversations': 'any',
    'openai-completions': 'required',
    'openai-responses': 'required',
    'azure-openai-responses': 'required',
    'openai-codex-responses': 'required',
}

interface RecordedCall {
    origin: string
    sessionId: string
    answerId: string
    actor?: ActorLike
    callRef?: LLMCallRef
    provider: string
    model: string
}

export class LLMClient {
    private static readonly modelsWithoutTemperature = new Set<string>()

    private readonly logger = new Logger()
    private readonly callTimeoutMs: number

    constructor () {
        this.callTimeoutMs = numberSetting('LLM_CALL_TIMEOUT_MS', DEFAULT_CALL_TIMEOUT_MS)
    }

    async chat (params: LLMChatParams): Promise<LLMResponse> {
        const {
            origin,
            sessionId,
            answerId,
            actor,
            messages,
            tools,
            toolChoice,
            temperature = DEFAULT_TEMPERATURE,
            thinking,
            callRef,
        } = params

        const { provider, model: modelName } = this.chooseModel(params)

        const { builtinModels } = await import('@earendil-works/pi-ai/providers/all')
        const models = builtinModels()
        const model = models.getModel(provider as KnownProvider, modelName as never)

        if (!model) throw new Error('[LLM Client] model not found')

        const resolvedChoice = toolChoice === 'required' ? REQUIRED_TOOL_CHOICE[model.api] : toolChoice
        if (toolChoice === 'required' && !resolvedChoice) throw new Error(`[LLM Client] forced tool choice is not supported for api ${model.api}`)

        const context = toPiContext({ messages, tools }, model)
        const reasoning = thinking && thinking !== 'off' ? thinking : undefined
        const ruleOmitsTemperature = omitsTemperature(provider, modelName, Boolean(reasoning))
        const transform = modelRequestTransform()
        const onPayload = transform && ((payload: unknown) => transform({ provider, model: modelName, api: model.api, payload: payload as Record<string, unknown> }))
        const send = (omitTemperature: boolean) => this.withDeadline(thinking === 'high' ? this.callTimeoutMs * HIGH_THINKING_TIMEOUT_FACTOR : this.callTimeoutMs, signal => {
            const apiKey = this.apiKeyOf(provider)
            const options = { ...(apiKey ? { apiKey } : {}), ...(omitTemperature || ruleOmitsTemperature ? {} : { temperature }), maxRetries: MAX_RETRIES, signal, ...(sessionId ? { sessionId } : {}), ...(onPayload ? { onPayload } : {}) }

            return resolvedChoice || thinking
                ? models.completeSimple(model, context, { ...options, ...(resolvedChoice ? { toolChoice: resolvedChoice as never } : {}), ...(reasoning ? { reasoning } : {}) })
                : models.complete(model, context, options)
        })

        const raw = await this.recorded(
            { origin, sessionId, answerId, actor, callRef, provider, model: modelName },
            context,
            () => this.withoutRejectedTemperature({ provider, model: modelName, thinking: Boolean(reasoning) }, send),
        )

        if (raw.stopReason === 'error' || raw.stopReason === 'aborted') {
            throw LLMError.fromProvider(raw.errorMessage ?? `request ${raw.stopReason}`)
        }

        return fromPiMessage(raw)
    }

    private apiKeyOf (provider: string): string | undefined {
        const name = provider === 'google' ? 'GEMINI_API_KEY' : `${provider.toUpperCase().replace(/-/g, '_')}_API_KEY`
        return secretManager.get(name) || undefined
    }

    private chooseModel (params: { provider?: string, modelName?: string, actor?: ActorLike }) {
        const { provider, modelName, actor } = params ?? {}

        if (Boolean(provider) !== Boolean(modelName)) throw new Error('[LLM Client] provider and modelName must be given together')

        return resolveModel({
            run: toModelRef({ provider, model: modelName }),
            user: toModelRef(actor?.profile?.preferences?.defaultModel),
        })
    }

    private async withDeadline (timeoutMs: number, call: (signal: AbortSignal) => Promise<AssistantMessage>): Promise<AssistantMessage> {
        for (let attempt = 1; attempt <= MAX_TIMEOUT_RETRIES + 1; attempt++) {
            const controller = new AbortController()
            let timer: NodeJS.Timeout | undefined

            const deadline = new Promise<undefined>(resolve => {
                timer = setTimeout(() => {
                    controller.abort()
                    resolve(undefined)
                }, timeoutMs)
            })

            const pending = call(controller.signal)
            pending.catch(() => undefined)

            const response = await Promise.race([pending, deadline]).finally(() => clearTimeout(timer))

            if (response) return response

            this.logger.warn({ attempt, timeoutMs }, '[LLM Service] The model did not answer in time')
        }

        throw new LLMError('LLM_TIMEOUT', `the model did not answer within ${timeoutMs} ms in ${MAX_TIMEOUT_RETRIES + 1} attempts`)
    }

    private async withoutRejectedTemperature (call: { provider: string, model: string, thinking: boolean }, send: (omitTemperature: boolean) => Promise<AssistantMessage>): Promise<AssistantMessage> {
        const key = `${call.provider}/${call.model}`
        const known = LLMClient.modelsWithoutTemperature.has(key)
        const response = await this.waitingOnRateLimit(() => send(known))

        if (known || response.stopReason !== 'error' || !rejectsSamplingParameter(response.errorMessage)) return response

        LLMClient.modelsWithoutTemperature.add(key)
        this.logger.warn({ ...call, error: response.errorMessage }, '[LLM Service] The model rejected the temperature setting, retrying without it. Add a rule in sampling-rules.ts to avoid this retry')

        return this.waitingOnRateLimit(() => send(true))
    }

    private async waitingOnRateLimit (run: () => Promise<AssistantMessage>): Promise<AssistantMessage> {
        let response = await run()

        for (let waits = 0; waits < MAX_RATE_LIMIT_WAITS && response.stopReason === 'error'; waits++) {
            const delay = LLMError.fromProvider(response.errorMessage ?? '').code === 'LLM_RATE_LIMITED' ? retryDelayMs(response.errorMessage) : undefined
            if (!delay) break

            this.logger.warn({ waitMs: delay }, '[LLM Service] Rate limited, waiting before retrying')
            await new Promise(resolve => setTimeout(resolve, delay))
            response = await run()
        }

        return response
    }

    private async recorded (call: RecordedCall, context: Context, run: () => Promise<AssistantMessage>): Promise<AssistantMessage> {
        const { origin, sessionId, answerId, actor, callRef } = call

        this.logger.debug({
            origin,
            context: {
                ...context,
                ...(context.systemPrompt ? { systemPrompt: this.formatSystemForLog(context.systemPrompt) } : {}),
                messages: this.formatMessagesForLog(context.messages),
            }
        }, '[LLM Service] context')

        const startedAt = Date.now()
        let response: AssistantMessage

        try {
            response = await run()
        } catch (error: any) {
            await this.recordFailure(call, error, Date.now() - startedAt)
            throw error
        }

        const durationMs = Date.now() - startedAt

        this.logger.debug({
            origin,
            response: {
                ...response,
                content: this.formatContentForLog(response?.content)
            }
        }, '[LLM Service] Response')

        await this.postResponse({ origin, sessionId, answerId, actor, callRef, response, durationMs })

        return response
    }

    private async postResponse (params: LLMPostResponseParams): Promise<any>  {
        const { origin, sessionId, answerId, actor, callRef, response, durationMs, error } = params ?? {}
        const failed = response.stopReason === 'error' || response.stopReason === 'aborted'

        addRunSpend(response?.usage?.cost?.total)

        await createLLMCall({
            payload: {
                origin,
                sessionId,
                answerId,
                response,
                costInUsd: response?.usage?.cost?.total,
                taskId: callRef?.taskId,
                turn: callRef?.turn,
                iteration: callRef?.iteration,
                durationMs,
                status: failed ? LLMCallStatus.FAILED : LLMCallStatus.COMPLETED,
                ...(failed ? { error: (error ?? response.errorMessage ?? response.stopReason).slice(0, ERROR_CHARS) } : {}),
            },
            actor
        })
    }

    private async recordFailure (call: RecordedCall, error: any, durationMs: number): Promise<void> {
        const message = String(error?.message ?? error)
        const response = {
            role: 'assistant',
            content: [],
            provider: call.provider,
            model: call.model,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
            stopReason: 'error',
            errorMessage: message.slice(0, ERROR_CHARS),
            timestamp: Date.now(),
        } as unknown as AssistantMessage

        try {
            await this.postResponse({ ...call, response, durationMs, error: message })
        } catch (failure: any) {
            this.logger.error({ error: failure?.message ?? failure }, '[LLM Service] The failed call could not be saved')
        }
    }

    private formatContentForLog (records?: any[]): any[] | undefined {
        return records?.map((record: any) => {
            if (record?.type === 'image') return { ...record, data: `[${record.data?.length ?? 0} base64 chars]` }
            if (record?.type !== 'text') return record

            return { ...record, text: this.formatTextForLog(record?.text) }
        })
    }

    private formatSystemForLog (systemPrompt: string): any {
        const parts = systemPrompt.split('\n\n').filter(Boolean)

        return parts.length > 1 ? parts.map(part => this.formatTextForLog(part)) : this.formatTextForLog(systemPrompt)
    }

    private formatTextForLog (text: any): any {
        if (typeof text !== 'string') return text

        const extracted = extractJSON(text)
        const isJson = extracted && Object.keys(extracted).length > 0

        return isJson ? extracted : text
    }

    private formatMessagesForLog (messages: Message[]): Message[] {
        return messages.map((message: any) => ({
            ...message,
            content: Array.isArray(message?.content) ? this.formatContentForLog(message.content) : this.formatTextForLog(message?.content)
        }))
    }
}

export interface LLMPostResponseParams {
    origin: string
    sessionId: string
    answerId: string
    actor?: ActorLike
    response: AssistantMessage
    callRef?: LLMCallRef
    durationMs?: number
    error?: string
}
