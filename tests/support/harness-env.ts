import { ObjectId } from 'nanosaas/db'
import { Agent, AgentLoop } from '@harness/index'
import type { TaskContextOptions } from '@harness/agent'
import { AgiLoop } from '@loops/agi/loop'
import { fastResponder } from '@loops/shared/skills'
import { confirmationGate, approvalRequest, mcpChangeReview, autonomousAnswer } from '@harness/skills'
import type { McpRunOptions } from '@harness/index'
import type { Tool } from '@tools/tool'
import type { Guard } from '@guardrails/guard'
import type { FilesConfig } from '@services/files'
import type { AttachmentsConfig } from '@harness/attachments'
import type { ActorLike } from 'nanosaas/common'
import { MemoryDb } from './memory-db'
import { ScriptedLLM } from './scripted-llm'
import { fakeMcp } from './fake-mcp'
import { fakeNano } from './fake-nanosaas'

export interface RunResult {
    data: any
    error?: string
}

export class HarnessEnv {
    readonly db = new MemoryDb()
    readonly llm = new ScriptedLLM()
    readonly user = { userId: new ObjectId().toString(), profile: { email: 'tester@example.com' }, isAdmin: () => false } as unknown as ActorLike
    readonly fast = { canAnswer: false, calls: 0, activity: undefined as unknown, title: undefined as unknown, remember: undefined as unknown, contexts: [] as any[] }
    readonly gate = { decision: 'CONFIRMED', calls: [] as Record<string, any>[] }
    readonly approval = { question: 'Do you confirm?', calls: [] as Record<string, any>[] }
    readonly review = { decision: 'ASK' as 'APPROVE' | 'ASK', question: 'Do you approve this server?', calls: [] as Record<string, any>[] }
    readonly autonomy = { decision: 'ANSWER' as 'ANSWER' | 'CANNOT_DETERMINE', answer: 'the blue one', fails: false, calls: [] as Record<string, any>[] }
    private spies: jest.SpyInstance[] = []

    start (): void {
        this.db.reset()
        this.db.install()
        this.llm.reset()
        this.llm.install()
        fakeMcp.reset()
        fakeNano.reset()
        this.fast.canAnswer = false
        this.fast.calls = 0
        this.fast.activity = undefined
        this.fast.title = undefined
        this.fast.remember = undefined
        this.fast.contexts = []
        this.gate.decision = 'CONFIRMED'
        this.gate.calls = []
        this.approval.question = 'Do you confirm?'
        this.approval.calls = []
        this.review.decision = 'ASK'
        this.review.question = 'Do you approve this server?'
        this.review.calls = []
        this.autonomy.decision = 'ANSWER'
        this.autonomy.answer = 'the blue one'
        this.autonomy.fails = false
        this.autonomy.calls = []

        this.spies = [
            jest.spyOn(fastResponder as any, 'run').mockImplementation(async (options: any) => {
                this.fast.calls++
                this.fast.contexts.push(options?.contextInjection)
                return { can_answer: this.fast.canAnswer, answer: 'fast answer', detected_language: 'es', ...(this.fast.activity !== undefined ? { activity: this.fast.activity } : {}), ...(this.fast.title !== undefined ? { title: this.fast.title } : {}), ...(this.fast.remember !== undefined ? { remember: this.fast.remember } : {}) }
            }),
            jest.spyOn(confirmationGate as any, 'run').mockImplementation(async (options: any) => {
                this.gate.calls.push(options)
                return { decision: this.gate.decision, acknowledgement: 'cancelled ok', clarification_prompt: 'sure?' }
            }),
            jest.spyOn(approvalRequest as any, 'run').mockImplementation(async (options: any) => {
                this.approval.calls.push(options)
                return { question: this.approval.question }
            }),
            jest.spyOn(mcpChangeReview as any, 'run').mockImplementation(async (options: any) => {
                this.review.calls.push(options)
                return { decision: this.review.decision, question: this.review.decision === 'ASK' ? this.review.question : '' }
            }),
            jest.spyOn(autonomousAnswer as any, 'run').mockImplementation(async (options: any) => {
                this.autonomy.calls.push(options)
                if (this.autonomy.fails) throw new Error('evaluator down')
                return { decision: this.autonomy.decision, answer: this.autonomy.decision === 'ANSWER' ? this.autonomy.answer : '' }
            }),
        ]
    }

    stop (): void {
        this.llm.restore()
        this.spies.forEach(spy => spy.mockRestore())
        this.spies = []
    }

    agent (tools: Tool[] = [], guards: Guard[] = [], options: { strictMode?: boolean, files?: FilesConfig, attachments?: AttachmentsConfig, taskContext?: TaskContextOptions } = {}): Agent {
        return new Agent({ loop: new AgiLoop(), tools, guards, ...options })
    }

    async send (agent: Agent, message: string, chatId?: string, options?: { executionMode?: 'interactive' | 'autonomous' }, run: McpRunOptions = {}): Promise<RunResult> {
        return agent.run({ input: { message, ...(chatId ? { chatId } : {}) }, ...(options ? { options } : {}), actor: this.user, ...run }) as Promise<RunResult>
    }

    tasks (): Record<string, any>[] {
        return this.db.tasks.all()
    }

    task (): Record<string, any> {
        return this.tasks()[0]
    }

    actions (): Record<string, any>[] {
        return this.db.actions.all()
    }

    workspaceItems (): Record<string, any>[] {
        return this.db.workspace.all()
    }

    traces (): Record<string, any>[] {
        return this.db.traces.all()
    }
}

export function useHarness (): HarnessEnv {
    const env = new HarnessEnv()
    beforeEach(() => env.start())
    afterEach(() => env.stop())
    return env
}

export function makeLoop (props: { initialNode: string; nodes: Record<string, (ctx: any, harness: any) => Promise<void>>; name?: string }) {
    return {
        name: props.name ?? 'test_loop',
        version: '1.0.0',
        author: { name: 'test', email: 'test@example.com' },
        initialNode: props.initialNode,
        nodes: props.nodes,
    } as unknown as AgentLoop
}
