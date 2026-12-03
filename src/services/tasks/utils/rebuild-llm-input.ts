import type { LLMMessage, LLMToolDefinition } from '@clients/llm/llm-types'
import type { LLMSnapshotProps } from '@services/llmcalls/entities/llm-snapshot.entity'
import { AgentAction, AgentActionProps } from '../entities/agent-action.entity'
import { AgentTask, AgentTaskProps, TurnRecord } from '../entities/agent-task.entity'

export enum LLMInputPart {
    SYSTEM_PROMPT = 'system_prompt',
    TOOL_LIST = 'tool_list',
    HARNESS_NOTICE = 'harness_notice',
}

export interface RebuiltLLMInput {
    record: TurnRecord
    messages: LLMMessage[]
    tools?: LLMToolDefinition[]
    missing: LLMInputPart[]
}

export function snapshotHashesOf (record?: TurnRecord): string[] {
    return [...(record?.request?.system ?? []), ...(record?.request?.tools ? [record.request.tools] : [])]
}

export function rebuildLLMInput (params: { task: AgentTaskProps, actions: AgentActionProps[], turn: number, snapshots?: LLMSnapshotProps[] }): RebuiltLLMInput | undefined {
    const { task: props, actions, turn, snapshots = [] } = params
    const record = props.turns?.find(item => item.turn === turn)

    if (!record) return undefined

    const task = AgentTask.fromJSON({ ...props, turns: props.turns!.filter(item => item.turn < turn) })
    task.setActions(actions.filter(action => action.turn !== undefined && action.turn < turn).map(action => AgentAction.fromJSON(action)))

    const contentOf = (hash?: string) => snapshots.find(snapshot => snapshot.hash === hash)?.content
    const system = (record.request?.system ?? []).map(contentOf)
    const tools = record.request?.tools ? contentOf(record.request.tools) : undefined
    const complete = Boolean(record.request) && system.every(content => content !== undefined)

    const missing = [
        ...(complete ? [] : [LLMInputPart.SYSTEM_PROMPT]),
        ...(complete && (!record.request!.tools || tools !== undefined) ? [] : [LLMInputPart.TOOL_LIST]),
        ...(record.openloopsVersion ? [] : [LLMInputPart.HARNESS_NOTICE]),
    ]

    return {
        record,
        messages: [
            ...system.filter((content): content is string => content !== undefined).map(content => ({ role: 'system' as const, content })),
            ...task.history(record.harness),
        ],
        ...(tools ? { tools: JSON.parse(tools) } : {}),
        missing,
    }
}
