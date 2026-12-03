import { createHash } from 'crypto'
import { reportError } from 'nanosaas/common'
import type { LLMMessage, LLMToolDefinition } from '@clients/llm/llm-types'
import { LLMSnapshot, LLMSnapshotKind } from '../entities/llm-snapshot.entity'
import { LLMSnapshotRepository } from '../repositories/llm-snapshot.repository'

export interface LLMRequestRefs {
    system: string[]
    tools?: string
}

export async function saveRequestSnapshots (call: { messages: LLMMessage[], tools?: LLMToolDefinition[] }, repository = new LLMSnapshotRepository()): Promise<LLMRequestRefs | undefined> {
    const save = async (kind: LLMSnapshotKind, content: string) => {
        const hash = createHash('sha256').update(`${kind}:${content}`).digest('hex')
        await repository.saveOnce(LLMSnapshot.fromJSON({ hash, kind, content }))
        return hash
    }

    try {
        const system: string[] = []

        for (const message of call.messages) {
            if (message.role === 'system') system.push(await save(LLMSnapshotKind.SYSTEM, message.content))
        }

        const tools = call.tools?.length ? await save(LLMSnapshotKind.TOOLS, JSON.stringify(call.tools)) : undefined

        return { system, ...(tools ? { tools } : {}) }
    } catch (error: any) {
        await reportError(error, { source: 'openloops', stage: 'llm_snapshots' })
        return undefined
    }
}
