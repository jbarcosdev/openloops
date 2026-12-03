import { OPENLOOPS_VERSION } from '@common/constants/version'
import { LLMInputPart, rebuildLLMInput, snapshotHashesOf } from '@services/tasks/utils/rebuild-llm-input'
import { act, say, useHarness } from '../support'

describe('AgiLoop observability', () => {
    const env = useHarness()

    const run = async () => {
        env.llm.script({ actions: [act('echo', { text: 'a' })] }, say('done'))
        await env.send(env.agent(), 'hola')

        return { task: env.db.tasks.find({})[0], actions: env.db.actions.find({}), traces: env.db.traces.find({}), snapshots: env.db.snapshots.find({}) }
    }

    it('keeps the answer, the time and the version on every turn, action and trace', async () => {
        const { task, actions, traces } = await run()
        const answerId = task.turns[0].answerId

        expect(answerId).toBeDefined()
        expect(task.turns.every((turn: any) => turn.answerId === answerId && turn.startedAt && turn.durationMs >= 0 && turn.openloopsVersion === OPENLOOPS_VERSION && turn.temperature === 0.3)).toBe(true)
        expect(actions.every(action => String(action.answerId) === answerId)).toBe(true)
        expect(traces.every(trace => trace.startedAt && trace.durationMs >= 0)).toBe(true)
    })

    it('says to the model client which task, turn and iteration each call belongs to', async () => {
        const { task } = await run()
        const calls = env.llm.calls.filter(call => call.origin === 'reasoning_engine')

        expect(calls.map(call => call.callRef?.turn)).toEqual([1, 2])
        expect(calls.every(call => call.callRef?.taskId === String(task._id) && call.callRef?.iteration !== undefined)).toBe(true)
    })

    it('saves each prompt and tool list once and rebuilds what a turn sent', async () => {
        const { task, actions, snapshots } = await run()
        const sent = env.llm.calls.filter(call => call.origin === 'reasoning_engine')[1]
        const rebuilt = rebuildLLMInput({ task, actions, turn: 2, snapshots })!

        expect(new Set(snapshots.map(snapshot => snapshot.hash)).size).toBe(snapshots.length)
        expect(snapshotHashesOf(task.turns[0])).toEqual(snapshotHashesOf(task.turns[1]))
        expect(rebuilt.missing).toEqual([])
        expect(rebuilt.messages.filter(message => !message.content.startsWith('{"tool_list"'))).toEqual(sent.messages)
        expect(rebuilt.messages.find(message => message.content.startsWith('{"tool_list"'))?.content).toContain(sent.toolList![0].name)
    })

    it('tells what is missing for a turn saved by an earlier version', async () => {
        const { task, actions } = await run()
        const old = { ...task, turns: task.turns.map(({ request, harness, openloopsVersion, ...turn }: any) => turn) }

        expect(rebuildLLMInput({ task: old, actions, turn: 2 })!.missing).toEqual([LLMInputPart.SYSTEM_PROMPT, LLMInputPart.TOOL_LIST, LLMInputPart.HARNESS_NOTICE])
    })
})
