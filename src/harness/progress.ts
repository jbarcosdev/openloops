import { createHash } from 'node:crypto'
import { AgentTask, ASK_USER, RESPOND, SAVE_CONTEXT, stableStringify } from '@services/tasks/entities/agent-task.entity'
import { collectStrings } from './utils/grounding'
import type { AgentAction } from '@services/tasks/entities/agent-action.entity'

const hash = (value: unknown): string => createHash('sha1').update(stableStringify(value) ?? '').digest('hex')

function resultOf (action: AgentAction): string {
    if (!action.outputRef) return hash(action.structuredOutput)

    const preview = action.outputStub?.preview ?? action.output?.preview

    return hash({ chars: action.outputChars, preview })
}

interface Seen {
    empty: boolean
    content: boolean
}

function look (value: unknown, echoed: Set<string>, seen: Seen): void {
    if (value === null || value === undefined || value === false || value === '') seen.empty = true
    else if (typeof value === 'string') seen.content ||= !echoed.has(value.trim().toLowerCase())
    else if (Array.isArray(value)) {
        if (!value.length) seen.empty = true
        value.forEach(item => look(item, echoed, seen))
    } else if (typeof value === 'object') {
        const entries = Object.values(value as object)

        if ((value as Record<string, unknown>).found === false || !entries.length) seen.empty = true
        else entries.forEach(item => look(item, echoed, seen))
    } else if (value !== 0) seen.content = true
}

function foundNothing (action: AgentAction): boolean {
    if (action.outputRef) return false

    const seen: Seen = { empty: false, content: false }
    look(action.structuredOutput, new Set(collectStrings(action.args).map(text => text.trim().toLowerCase())), seen)

    return seen.empty && !seen.content
}

function callOf (action: AgentAction): string {
    return hash([action.name, action.args ?? {}, resultOf(action)])
}

export interface Idle {
    turns: number
    failed: number
}

export function idleTurns (task: AgentTask): Idle {
    const seen = new Set<string>()
    const byTurn = new Map<number, AgentAction[]>()
    let idle: Idle = { turns: 0, failed: 0 }

    for (const action of task.actions) {
        if (action.turn !== undefined) byTurn.set(action.turn, [...(byTurn.get(action.turn) ?? []), action])
    }

    for (const turn of Array.from(byTurn.keys()).sort((a, b) => a - b)) {
        const actions = byTurn.get(turn)!
        if (!actions.every(action => action.isTerminal)) break

        let productive = false

        for (const action of actions) {
            if (action.status !== 'completed' || action.name === RESPOND || action.name === SAVE_CONTEXT) continue

            if (action.name === ASK_USER) {
                productive = true
                continue
            }

            if (foundNothing(action)) continue

            const key = callOf(action)
            if (!seen.has(key)) productive = true
            seen.add(key)
        }

        idle = productive ? { turns: 0, failed: 0 } : { turns: idle.turns + 1, failed: idle.failed + (actions.some(action => action.status === 'failed') ? 1 : 0) }
    }

    return idle
}
