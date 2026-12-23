import { idleTurns } from '@harness/progress'
import { AgentTask } from '@services/tasks/entities/agent-task.entity'
import { newTask } from '../support'

const tools = ['ext', 'other_ext', 'harness_read_context', 'harness_save_context', 'harness_ask_user', 'harness_respond']

function turn (task: AgentTask, calls: { tool: string, args?: Record<string, unknown>, output?: unknown, fails?: boolean }[]) {
    const actions = task.addTurn({ reasoning: 'r', actions: calls.map(call => ({ tool: call.tool, arguments: call.args ?? {} })) }, { declaredTools: tools })

    actions.forEach((action, index) => {
        const call = calls[index]
        if (call.fails) action.markFailed({ message: 'no', retryable: false })
        else action.markCompleted(call.output ?? { ok: true })
    })
}

describe('idle turns', () => {
    it('is zero for a task that has not run anything', () => {
        expect(idleTurns(newTask())).toEqual({ turns: 0, failed: 0 })
    })

    it('does not count a turn that brought a result the task did not have', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'b' }, output: { v: 2 } }])
        turn(task, [{ tool: 'ext', args: { id: 'c' }, output: { v: 3 } }])

        expect(idleTurns(task).turns).toBe(0)
    })

    it('counts a turn that repeated a call with the same result, and resets with something new', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        expect(idleTurns(task)).toEqual({ turns: 2, failed: 0 })

        turn(task, [{ tool: 'ext', args: { id: 'b' }, output: { v: 2 } }])
        expect(idleTurns(task).turns).toBe(0)
    })

    it('counts as new the same call when its result is different', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { status: 'pending' } }])
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { status: 'done' } }])

        expect(idleTurns(task).turns).toBe(0)
    })

    it('finds a cycle: going back and forth between two calls brings nothing after the first round', () => {
        const task = newTask()
        const a = { tool: 'ext', args: { id: 'a' }, output: { v: 1 } }
        const b = { tool: 'other_ext', args: { id: 'b' }, output: { v: 2 } }
        turn(task, [a])
        turn(task, [b])
        turn(task, [a])
        turn(task, [b])
        turn(task, [a])

        expect(idleTurns(task).turns).toBe(3)
    })

    it('counts the turns where every call failed, even when the arguments change, and says how many failed', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, fails: true }])
        turn(task, [{ tool: 'ext', args: { id: 'b' }, fails: true }])
        turn(task, [{ tool: 'ext', args: { id: 'c' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'd' }, fails: true }])

        expect(idleTurns(task)).toEqual({ turns: 1, failed: 1 })
    })

    it('counts a turn that mixes a failure with something new as progress', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, fails: true }, { tool: 'other_ext', args: { id: 'b' }, output: { v: 1 } }])

        expect(idleTurns(task).turns).toBe(0)
    })

    it('does not take a note that the model saves as something new, but a new part that it reads is', () => {
        const task = newTask()
        turn(task, [{ tool: 'harness_save_context', args: { name: 'n1', content: 'x' } }])
        turn(task, [{ tool: 'harness_save_context', args: { name: 'n2', content: 'y' } }])
        expect(idleTurns(task).turns).toBe(2)

        turn(task, [{ tool: 'harness_read_context', args: { name: 'out_1', path: 'rows[0]' }, output: { row: 0 } }])
        expect(idleTurns(task).turns).toBe(0)
    })

    it('does not take as new a result that found nothing, however the question changes', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { query: 'spotify invoice' }, output: { query: 'spotify invoice', results: [], total: 0 } }])
        turn(task, [{ tool: 'ext', args: { query: 'invoice spotify 2026' }, output: { query: 'invoice spotify 2026', results: [], total: 0 } }])
        turn(task, [{ tool: 'harness_read_context', args: { name: 'missing' }, output: { found: false, error: 'There is no workspace item named "missing"' } }])

        expect(idleTurns(task).turns).toBe(3)
    })

    it('still takes as new an acknowledgement or a result with something in it', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { ok: true } }])
        turn(task, [{ tool: 'ext', args: { id: 'b' }, output: { ok: true } }])
        turn(task, [{ tool: 'ext', args: { query: 'stripe' }, output: { query: 'stripe', results: [{ id: 'in_1' }] } }])

        expect(idleTurns(task).turns).toBe(0)
    })

    it('takes any answer of the user as new', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'harness_ask_user', args: { question: 'Which one?' }, output: { answer: 'the first' } }])

        expect(idleTurns(task).turns).toBe(0)
    })

    it('compares the large outputs by their size and preview, not by the name of the item', () => {
        const task = newTask()
        const [first] = task.addTurn({ reasoning: 'r', actions: [{ tool: 'ext', arguments: { q: 'x' } }] }, { declaredTools: tools })
        first.markCompleted({ rows: 1 })
        first.keepOutputWithStub({ ref: 'out_1_1', totalChars: 9000, preview: 'same start', outline: {} } as any)
        const [second] = task.addTurn({ reasoning: 'r', actions: [{ tool: 'ext', arguments: { q: 'x' } }] }, { declaredTools: tools })
        second.markCompleted({ rows: 1 })
        second.keepOutputWithStub({ ref: 'out_2_1', totalChars: 9000, preview: 'same start', outline: {} } as any)

        expect(idleTurns(task).turns).toBe(1)
    })

    it('stops reading at a turn that has not finished', () => {
        const task = newTask()
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        turn(task, [{ tool: 'ext', args: { id: 'a' }, output: { v: 1 } }])
        task.addTurn({ reasoning: 'r', actions: [{ tool: 'ext', arguments: { id: 'a' } }] }, { declaredTools: tools })

        expect(idleTurns(task).turns).toBe(1)
    })
})
