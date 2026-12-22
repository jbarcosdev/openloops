import { estimateTokens } from '@harness/history'
import * as models from '@clients/llm/model-resolution'
import { useHarness, makeTool, act, say, type ScriptedTurn } from '../support'

const TURNS = 6
const NOTE_CHARS = 1200
const HISTORY_FROM_MESSAGE = 2

describe('trimming of the turns of a task', () => {
    const env = useHarness()
    const llm = env.llm

    const noteTool = (name: string) => makeTool({
        name,
        description: 'returns a note',
        required: ['n'],
        properties: { n: { type: 'number', description: 'n' } },
        handler: async (params: any) => ({ note: `note-${params.n}-${'x'.repeat(NOTE_CHARS)}` }),
    })
    const notes = [noteTool('t_note'), noteTool('t_memo')]

    const walk = (): ScriptedTurn[] => [
        ...Array.from({ length: TURNS }, (_, i): ScriptedTurn => ({ reasoning: `think-${i + 1}`, state: { objective: 'collect', progress: `done-${i + 1}` }, actions: [act(i % 2 ? 't_memo' : 't_note', { n: i + 1 })] })),
        say('all notes collected'),
    ]

    const historySize = (params: { messages: unknown[] }) => estimateTokens(JSON.stringify(params.messages.slice(HISTORY_FROM_MESSAGE)))
    const text = (index: number, message: number) => llm.call(index).messages[message].content as string

    describe('when the prompt grows over the limit', () => {
        beforeEach(async () => {
            llm.script(...walk())
            llm.promptTokens = historySize
            await env.send(env.agent(notes, [], { taskContext: { maxPromptTokens: 1500 } }), 'collect the notes')
        })

        it('does not touch the early calls and trims once the last call went over the limit', () => {
            const sizes = llm.calls.map(call => historySize(call))
            const first = sizes.findIndex(size => size > 1500)

            expect(first).toBeGreaterThan(0)
            expect(text(first, 2)).toContain('think-1')
            expect(text(first + 1, 2)).not.toContain('think-1')
            expect(text(first + 1, 2)).toContain('t_note')
        })

        it('keeps the reasoning and the state of the latest turns and drops those of the old ones', () => {
            const last = llm.calls.length - 1
            const history = llm.call(last).messages.slice(HISTORY_FROM_MESSAGE).map(message => message.content as string).join('\n')

            expect(history).not.toContain('think-1')
            expect(history).not.toContain('done-1')
            expect(history).toContain(`think-${TURNS}`)
            expect(history).toContain(`done-${TURNS}`)
        })

        it('moves the full output of an old turn to the workspace and leaves its reference in the prompt', () => {
            const last = llm.calls.length - 1
            const observations = JSON.parse(text(last, 3))

            expect(observations.OBSERVATIONS[0].output).toMatchObject({ workspace_ref: 'out_1_1', total_chars: expect.any(Number) })
            expect(env.workspaceItems().find(item => item.name === 'out_1_1')?.content).toEqual({ note: expect.stringContaining('note-1-') })
        })

        it('keeps the old part of the prompt the same between two calls until the next trim', () => {
            const last = llm.calls.length - 1
            const task = env.task()

            expect(task.trimmedUpTo).toBeGreaterThan(0)
            expect(text(last, 2)).toBe(text(last - 1, 2))
        })

        it('records the size of each prompt and a trace of the trim, and still finishes the task', () => {
            const [task] = env.tasks()

            expect(task.turns.every((turn: any) => turn.promptTokens > 0)).toBe(true)
            expect(env.traces().some(trace => /reduced to one line per action/.test(trace.reasoning))).toBe(true)
            expect(task.status).toBe('completed')
        })
    })

    it('does not trim while the prompt stays under the limit', async () => {
        llm.script(...walk())
        llm.promptTokens = historySize
        await env.send(env.agent(notes, [], { taskContext: { maxPromptTokens: 1_000_000 } }), 'collect the notes')

        expect(env.task().trimmedUpTo).toBeUndefined()
        expect(text(llm.calls.length - 1, 2)).toContain('think-1')
        expect(env.workspaceItems().find(item => item.name === 'out_1_1')).toBeUndefined()
    })

    describe('without a limit of its own', () => {
        afterEach(() => jest.restoreAllMocks())

        const run = async () => {
            llm.script(...walk())
            await env.send(env.agent(notes), 'collect the notes')
        }

        it('trims over the window of the model minus its longest output and one full result', async () => {
            jest.spyOn(models, 'modelLimits').mockResolvedValue({ contextWindow: 200_000, maxTokens: 64_000 })
            llm.promptTokens = () => 200_000 - 64_000 - 25_000 + 1
            await run()

            expect(env.task().trimmedUpTo).toBeGreaterThan(0)
        })

        it('does not trim at the limit itself', async () => {
            jest.spyOn(models, 'modelLimits').mockResolvedValue({ contextWindow: 200_000, maxTokens: 64_000 })
            llm.promptTokens = () => 200_000 - 64_000 - 25_000
            await run()

            expect(env.task().trimmedUpTo).toBeUndefined()
        })

        it('does not trim when the model is not in the registry', async () => {
            jest.spyOn(models, 'modelLimits').mockResolvedValue(undefined)
            llm.promptTokens = () => 10_000_000
            await run()

            expect(env.task().trimmedUpTo).toBeUndefined()
        })
    })

    it('keeps as many complete turns as keepRecentTurns says', async () => {
        llm.script(...walk())
        llm.promptTokens = historySize
        await env.send(env.agent(notes, [], { taskContext: { maxPromptTokens: 1500, keepRecentTurns: 2 } }), 'collect the notes')

        const last = llm.calls.length - 1
        const history = llm.call(last).messages.slice(HISTORY_FROM_MESSAGE).map(message => message.content as string).join('\n')

        expect(history).toContain(`think-${TURNS}`)
        expect(history).toContain(`think-${TURNS - 1}`)
        expect(history).not.toContain(`think-${TURNS - 2}`)
    })
})
