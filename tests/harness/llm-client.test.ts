import { LLMClient } from '@clients/llm/llm-client'
import { runWithModelRequestTransform } from '@clients/llm/request-transform'
import { LLMError, rejectsSamplingParameter, retryDelayMs } from '@clients/llm/llm-error'
import { toPiContext, fromPiMessage } from '@clients/llm/pi-ai-adapter'
import { createLLMCall } from '@services/llmcalls'
import { runSpend, runWithRunSpend } from '@services/llmcalls/utils/run-spend'

const mockModels = {
    getModel: jest.fn(),
    complete: jest.fn(),
    completeSimple: jest.fn(),
}

jest.mock('@earendil-works/pi-ai/providers/all', () => ({
    builtinModels: () => mockModels,
}), { virtual: true })

const reply = (text = '{"ok":true}') => ({
    role: 'assistant',
    content: [{ type: 'text', text }],
    stopReason: 'stop',
    usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { total: 0.25 } },
    responseId: 'resp-1',
    model: 'm',
})

const failure = (errorMessage: string) => ({ ...reply(''), content: [], stopReason: 'error', errorMessage })

const params = (extra: Record<string, any> = {}) => ({
    origin: 'test',
    sessionId: 's',
    answerId: 'a',
    messages: [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'hi' }],
    provider: 'anthropic',
    modelName: 'claude-sonnet-5-5',
    temperature: 0.3,
    ...extra,
})

describe('LLMError classification', () => {
    it.each([
        ['400 {"type":"error","error":{"type":"invalid_request_error","message":"`temperature` is not supported for this model"}}'],
        ["Unsupported value: 'temperature' does not support 0.3 with this model. Only the default (1) value is supported."],
        ['top_p: Setting top_p is deprecated for this model'],
        ['Validation error: `temperature` may only be set to 1 when thinking is enabled or in adaptive mode.'],
    ])('sees a rejected sampling parameter: %s', detail => {
        expect(LLMError.fromProvider(detail).code).toBe('LLM_UNSUPPORTED_PARAMETER')
    })

    it('keeps the other codes apart', () => {
        expect(LLMError.fromProvider('429 rate limit exceeded, temperature of the room').code).toBe('LLM_RATE_LIMITED')
        expect(LLMError.fromProvider('503 service unavailable').code).toBe('LLM_UNAVAILABLE')
        expect(LLMError.fromProvider('You exceeded your current quota, check billing').code).toBe('LLM_QUOTA_EXCEEDED')
        expect(LLMError.fromProvider('something odd').code).toBe('LLM_FAILED')
    })

    it.each([
        ['401 {"error":{"type":"authentication_error","message":"invalid x-api-key"}}', 'LLM_AUTH_FAILED', false],
        ['403 Forbidden: permission denied for this model', 'LLM_AUTH_FAILED', false],
        ['400 prompt is too long: 250000 tokens > 200000 maximum', 'LLM_CONTEXT_TOO_LONG', false],
        ["This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens", 'LLM_CONTEXT_TOO_LONG', false],
        ['The input token count exceeds the maximum number of tokens allowed', 'LLM_CONTEXT_TOO_LONG', false],
        ['400 Your request was rejected by the content filter', 'LLM_CONTENT_FILTERED', false],
        ['Response blocked due to SAFETY', 'LLM_CONTENT_FILTERED', false],
        ['The response was truncated because it reached max_tokens', 'LLM_INCOMPLETE_RESPONSE', true],
    ])('tells apart %s', (detail, code, retryable) => {
        const error = LLMError.fromProvider(detail)

        expect(error.code).toBe(code)
        expect(error.isRetryable).toBe(retryable)
        expect(error.userMessage).not.toBe(LLMError.fromProvider('something odd').userMessage)
    })

    it('still sees a rate limit that talks about tokens', () => {
        expect(LLMError.fromProvider('429 rate limit reached: too many tokens per minute').code).toBe('LLM_RATE_LIMITED')
    })

    it('does not mistake an unrelated 400 for a sampling error', () => {
        expect(rejectsSamplingParameter('invalid api key')).toBe(false)
        expect(rejectsSamplingParameter(undefined)).toBe(false)
    })

    it('marks quota as not retryable and gives a user message', () => {
        const error = LLMError.fromProvider('insufficient_quota')
        expect(error.isRetryable).toBe(false)
        expect(error.userMessage).toContain('quota')
    })

    it('reads the retry delay and refuses waits above a minute', () => {
        expect(retryDelayMs('Please retry in 2s')).toBe(3000)
        expect(retryDelayMs('Please retry in 120s')).toBeUndefined()
        expect(retryDelayMs('no hint')).toBeUndefined()
    })
})

describe('LLMClient.chat', () => {
    let waits: number[]
    let timer: jest.SpyInstance

    beforeEach(() => {
        ;(LLMClient as any).modelsWithoutTemperature.clear()
        mockModels.getModel.mockReset().mockReturnValue({ id: 'm', api: 'x', provider: 'p' })
        mockModels.complete.mockReset()
        mockModels.completeSimple.mockReset()
        waits = []
        timer = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
            waits.push(ms ?? 0)
            fn()
            return 0 as any
        }) as any)
    })

    afterEach(() => timer.mockRestore())

    it('saves a call that fails, with its error, its duration and where it happened', async () => {
        mockModels.completeSimple.mockRejectedValue(new Error('socket hang up'))

        await expect(new LLMClient().chat({ origin: 'reasoning_engine', sessionId: 's', answerId: 'a', messages: [{ role: 'user', content: 'hi' }], thinking: 'low', callRef: { taskId: 't', turn: 2, iteration: 3 } })).rejects.toThrow('socket hang up')

        expect(createLLMCall).toHaveBeenLastCalledWith(expect.objectContaining({ payload: expect.objectContaining({ status: 'failed', error: 'socket hang up', taskId: 't', turn: 2, iteration: 3, durationMs: expect.any(Number) }) }))
    })

    it('returns the parsed response and records the call', async () => {
        mockModels.complete.mockResolvedValue(reply('{"a":1}'))
        const response = await new LLMClient().chat(params())

        expect(response).toMatchObject({ text: '{"a":1}', stopReason: 'stop', responseId: 'resp-1' })
        expect(response.usage.costInUsd).toBe(0.25)
        expect(createLLMCall).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ origin: 'test', sessionId: 's' }) }))
    })

    it('adds the cost of each call to the spend of the run', async () => {
        mockModels.complete.mockResolvedValue(reply())

        const spent = await runWithRunSpend(async () => {
            await new LLMClient().chat(params())
            await new LLMClient().chat(params())

            return runSpend()
        })

        expect(spent).toBe(0.5)
    })

    it('uses the simple completion when a tool choice is given', async () => {
        mockModels.completeSimple.mockResolvedValue(reply())
        await new LLMClient().chat(params({ toolChoice: 'none' }))

        expect(mockModels.complete).not.toHaveBeenCalled()
        expect(mockModels.completeSimple.mock.calls[0][2]).toMatchObject({ toolChoice: 'none', temperature: 0.3 })
    })

    describe('the transform of the request', () => {
        it('is not sent to the provider library when there is none', async () => {
            mockModels.complete.mockResolvedValue(reply())
            await new LLMClient().chat(params())

            expect(mockModels.complete.mock.calls[0][2]).not.toHaveProperty('onPayload')
        })

        it('receives the provider, the model, the api and the payload and answers the new payload', async () => {
            mockModels.getModel.mockReturnValue({ api: 'openai-responses', id: 'gpt-6-sol', provider: 'openai' })
            mockModels.complete.mockResolvedValue(reply())
            const transform = jest.fn(({ payload }) => ({ ...payload, safety_identifier: 'user-1' }))

            await runWithModelRequestTransform(transform, () => new LLMClient().chat(params({ provider: 'openai', modelName: 'gpt-6-sol' })))
            const payload = await mockModels.complete.mock.calls[0][2].onPayload({ model: 'gpt-6-sol' })

            expect(transform).toHaveBeenCalledWith({ provider: 'openai', model: 'gpt-6-sol', api: 'openai-responses', payload: { model: 'gpt-6-sol' } })
            expect(payload).toEqual({ model: 'gpt-6-sol', safety_identifier: 'user-1' })
        })
    })

    describe('the thinking effort', () => {
        it('keeps the default completion, with no reasoning setting, when it is not given', async () => {
            mockModels.complete.mockResolvedValue(reply())
            await new LLMClient().chat(params())

            expect(mockModels.completeSimple).not.toHaveBeenCalled()
            expect(mockModels.complete.mock.calls[0][2]).not.toHaveProperty('reasoning')
        })

        it.each(['low', 'medium', 'high'])('asks the simple completion for %s reasoning and keeps the temperature', async effort => {
            mockModels.completeSimple.mockResolvedValue(reply())
            await new LLMClient().chat(params({ thinking: effort }))

            expect(mockModels.complete).not.toHaveBeenCalled()
            expect(mockModels.completeSimple.mock.calls[0][2]).toMatchObject({ reasoning: effort, temperature: 0.3 })
            expect(mockModels.completeSimple.mock.calls[0][2]).not.toHaveProperty('toolChoice')
        })

        it('turns the thinking off by leaving the reasoning out of the simple completion', async () => {
            mockModels.completeSimple.mockResolvedValue(reply())
            await new LLMClient().chat(params({ thinking: 'off' }))

            expect(mockModels.complete).not.toHaveBeenCalled()
            expect(mockModels.completeSimple.mock.calls[0][2]).not.toHaveProperty('reasoning')
        })

        it.each([
            ['amazon-bedrock', 'us.anthropic.claude-sonnet-5-5-v1:0', 'low', false],
            ['amazon-bedrock', 'us.anthropic.claude-sonnet-5-5-v1:0', 'off', true],
            ['amazon-bedrock', 'amazon.nova-pro-v1:0', 'low', true],
            ['anthropic', 'claude-sonnet-5-5', 'low', true],
            ['openai', 'gpt-6-luna', 'low', false],
            ['openai', 'gpt-6-luna', 'off', true],
        ])('follows the sampling rules for %s %s with %s thinking', async (provider, modelName, thinking, sendsTemperature) => {
            mockModels.completeSimple.mockResolvedValue(reply())
            mockModels.complete.mockResolvedValue(reply())
            await new LLMClient().chat(params({ provider, modelName, thinking }))

            const options = (mockModels.completeSimple.mock.calls[0] ?? mockModels.complete.mock.calls[0])[2]
            expect('temperature' in options).toBe(sendsTemperature)
        })

        it('combines it with a forced tool choice', async () => {
            mockModels.getModel.mockReturnValue({ api: 'anthropic-messages', id: 'm', provider: 'p' })
            mockModels.completeSimple.mockResolvedValue(reply())
            await new LLMClient().chat(params({ thinking: 'low', toolChoice: 'required' }))

            expect(mockModels.completeSimple.mock.calls[0][2]).toMatchObject({ reasoning: 'low', toolChoice: 'any' })
        })
    })

    it.each([
        ['anthropic-messages', 'any'],
        ['openai-completions', 'required'],
        ['openai-responses', 'required'],
        ['google-generative-ai', 'any'],
    ])('maps a required tool choice to the value of %s', async (api, expected) => {
        mockModels.getModel.mockReturnValue({ api, id: 'm', provider: 'p' })
        mockModels.completeSimple.mockResolvedValue(reply())
        await new LLMClient().chat(params({ toolChoice: 'required' }))

        expect(mockModels.completeSimple.mock.calls[0][2]).toMatchObject({ toolChoice: expected })
    })

    it('uses claude-haiku-5-5 of anthropic when no model is given', async () => {
        mockModels.complete.mockResolvedValue(reply())
        const { provider, modelName, ...withoutModel } = params()
        await new LLMClient().chat(withoutModel)

        expect(mockModels.getModel).toHaveBeenCalledWith('anthropic', 'claude-haiku-5-5')
    })

    it('fails when the api has no forced tool choice', async () => {
        mockModels.getModel.mockReturnValue({ api: 'unknown-api', id: 'm', provider: 'p' })
        await expect(new LLMClient().chat(params({ toolChoice: 'required' }))).rejects.toThrow('forced tool choice is not supported')
    })

    it('logs every system message, including the tool list', async () => {
        mockModels.getModel.mockReturnValue({ api: 'openai-responses', id: 'm', provider: 'p' })
        mockModels.complete.mockResolvedValue(reply())
        const client = new LLMClient()
        const debug = jest.spyOn((client as any).logger, 'debug').mockImplementation(() => undefined)

        await client.chat(params({ messages: [{ role: 'system', content: '{"rules":1}' }, { role: 'system', content: '{"tool_list":[{"name":"t"}]}' }, { role: 'user', content: 'hi' }] }))

        const logged = debug.mock.calls.find(call => call[1] === '[LLM Service] context')![0] as any
        expect(logged.context.systemPrompt).toEqual([{ rules: 1 }, { tool_list: [{ name: 't' }] }])
    })

    it('fails when the model does not exist', async () => {
        mockModels.getModel.mockReturnValue(undefined)
        await expect(new LLMClient().chat(params())).rejects.toThrow('model not found')
    })

    it('throws a classified LLMError when the provider reports an error', async () => {
        mockModels.complete.mockResolvedValue(failure('503 service unavailable'))

        await expect(new LLMClient().chat(params())).rejects.toMatchObject({ code: 'LLM_UNAVAILABLE', isRetryable: true })
    })

    describe('temperature', () => {
        const rejection = failure('400 `temperature` is not supported for this model')

        it('retries once without temperature when the model rejects it', async () => {
            mockModels.complete.mockResolvedValueOnce(rejection).mockResolvedValueOnce(reply())
            const response = await new LLMClient().chat(params())

            expect(response.stopReason).toBe('stop')
            expect(mockModels.complete).toHaveBeenCalledTimes(2)
            expect(mockModels.complete.mock.calls[0][2]).toHaveProperty('temperature', 0.3)
            expect(mockModels.complete.mock.calls[1][2]).not.toHaveProperty('temperature')
        })

        it('remembers the model and omits temperature from the start afterwards', async () => {
            mockModels.complete.mockResolvedValueOnce(rejection).mockResolvedValue(reply())
            const client = new LLMClient()
            await client.chat(params())
            mockModels.complete.mockClear()

            await client.chat(params())
            expect(mockModels.complete).toHaveBeenCalledTimes(1)
            expect(mockModels.complete.mock.calls[0][2]).not.toHaveProperty('temperature')
        })

        it('keeps temperature for other models', async () => {
            mockModels.complete.mockResolvedValueOnce(rejection).mockResolvedValue(reply())
            await new LLMClient().chat(params())
            mockModels.complete.mockClear()

            await new LLMClient().chat(params({ provider: 'openai', modelName: 'gpt-4o-mini' }))
            expect(mockModels.complete.mock.calls[0][2]).toHaveProperty('temperature', 0.3)
        })

        it('does not retry unrelated errors', async () => {
            mockModels.complete.mockResolvedValue(failure('something odd happened'))

            await expect(new LLMClient().chat(params())).rejects.toMatchObject({ code: 'LLM_FAILED' })
            expect(mockModels.complete).toHaveBeenCalledTimes(1)
        })
    })

    describe('rate limits', () => {
        const rateLimitWaits = () => waits.filter(ms => ms !== 60000)

        it('waits the delay the provider asks for and tries again', async () => {
            mockModels.complete.mockResolvedValueOnce(failure('429 rate limit. Please retry in 2s')).mockResolvedValueOnce(reply())
            const response = await new LLMClient().chat(params())

            expect(response.stopReason).toBe('stop')
            expect(rateLimitWaits()).toEqual([3000])
        })

        it('gives up after two waits', async () => {
            mockModels.complete.mockResolvedValue(failure('429 rate limit. Please retry in 1s'))

            await expect(new LLMClient().chat(params())).rejects.toMatchObject({ code: 'LLM_RATE_LIMITED' })
            expect(mockModels.complete).toHaveBeenCalledTimes(3)
            expect(rateLimitWaits()).toEqual([2000, 2000])
        })

        it('does not wait when the provider gives no delay or a very long one', async () => {
            mockModels.complete.mockResolvedValue(failure('429 rate limit exceeded'))
            await expect(new LLMClient().chat(params())).rejects.toMatchObject({ code: 'LLM_RATE_LIMITED' })
            expect(rateLimitWaits()).toEqual([])

            mockModels.complete.mockResolvedValue(failure('429 rate limit. Please retry in 600s'))
            await expect(new LLMClient().chat(params())).rejects.toMatchObject({ code: 'LLM_RATE_LIMITED' })
            expect(rateLimitWaits()).toEqual([])
        })
    })
})

describe('pi-ai adapter', () => {
    const model: any = { id: 'm', api: 'x', provider: 'p' }

    it('moves leading system messages into the system prompt', () => {
        const context = toPiContext({ messages: [{ role: 'system', content: 'a' }, { role: 'system', content: 'b' }, { role: 'user', content: 'hi' }] }, model)

        expect(context.systemPrompt).toBe('a\n\nb')
        expect(context.messages).toHaveLength(1)
    })

    it('keeps a system message that comes after the conversation started', () => {
        const context = toPiContext({ messages: [{ role: 'user', content: 'hi' }, { role: 'system', content: 'late' }] }, model)
        expect(context.messages.map(m => m.role)).toEqual(['user', 'system'])
    })

    it('declares tools and converts assistant and tool messages', () => {
        const context = toPiContext({
            messages: [
                { role: 'user', content: 'hi' },
                { role: 'assistant', content: 'calling', toolCalls: [{ id: '1', name: 't', arguments: { a: 1 } }] },
                { role: 'tool', toolCallId: '1', toolName: 't', content: 'done' },
            ],
            tools: [{ name: 't', description: 'd', parameters: { type: 'object' } }],
        }, model)

        expect(context.tools).toEqual([{ name: 't', description: 'd', parameters: { type: 'object' } }])
        expect(toPiContext({ messages: [], tools: [{ name: 't', description: 'd', parameters: { type: 'object' }, strict: true }] }, model).tools).toEqual([{ name: 't', description: 'd', parameters: { type: 'object' }, constrainedSampling: { type: 'json_schema', strict: 'prefer' } }])
        expect((context.messages[1] as any).stopReason).toBe('toolUse')
        expect((context.messages[2] as any).role).toBe('toolResult')
    })

    it('maps a provider message back, including tool calls and stop reasons', () => {
        const response = fromPiMessage({
            ...reply('text'),
            content: [{ type: 'text', text: 'text' }, { type: 'toolCall', id: '1', name: 't', arguments: { a: 1 } }],
            stopReason: 'toolUse',
        } as any)

        expect(response.text).toBe('text')
        expect(response.toolCalls).toEqual([{ id: '1', name: 't', arguments: { a: 1 } }])
        expect(response.stopReason).toBe('tool_use')
    })
})
