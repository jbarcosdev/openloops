import { AgentLoop, AgentStatus, Harness, RunContext } from '@harness/index'
import { findInvoker } from '@services/tasks/entities/agent-task.entity'
import { fastResponder } from '../shared/skills'
import { opaqueIdentifiers, ungroundedIdentifiers, UNGROUNDED_PHRASE } from '@harness/utils/grounding'
import { idleTurns } from '@harness/progress'
import { reasoningEngine } from './skills/reasoning-engine'
import { cleanActivity } from '@harness/utils/activity'
import { attachmentRefs, withAttachmentNames } from '@harness/attachments'
import { OPENLOOPS_VERSION } from '@common/constants/version'
import { HarnessTool } from '@tools/harness-tool'

// Longest run of turns without anything new seen in 259 tasks that ended well (sofiapp, 22 Dec 2026) and before three models gave up on a dead end
const WARN_AFTER_IDLE_TURNS = 3
// Twice the warning, so a model that still explores is not cut and a loop costs at most six turns (provisional, see docs/loops.md)
const STOP_AFTER_IDLE_TURNS = 6
const BLOCK_DUPLICATES = false

export interface AgiLoopOptions {
    warnAfterIdleTurns?: number
    stopAfterIdleTurns?: number
}

export class AgiLoop extends AgentLoop {
    private readonly warnAfterIdleTurns: number
    private readonly stopAfterIdleTurns: number

    constructor (options: AgiLoopOptions = {}) {
        super()

        this.warnAfterIdleTurns = options.warnAfterIdleTurns ?? WARN_AFTER_IDLE_TURNS
        this.stopAfterIdleTurns = options.stopAfterIdleTurns ?? STOP_AFTER_IDLE_TURNS

        if (!Number.isInteger(this.warnAfterIdleTurns) || this.warnAfterIdleTurns < 1) throw new Error('[AGI LOOP] warnAfterIdleTurns must be a whole number greater than 0')
        if (!Number.isInteger(this.stopAfterIdleTurns) || this.stopAfterIdleTurns <= this.warnAfterIdleTurns) throw new Error('[AGI LOOP] stopAfterIdleTurns must be a whole number greater than warnAfterIdleTurns')
    }

    get initialNode () {
        return this.nodes.fast_responder
    }

    get nodes () {
        return {
            fast_responder: this.fastResponder,
            reasoning_engine: this.reasoningEngine,
            action_engine: this.actionEngine,
        }
    }

    get name () {
        return 'agi'
    }

    get version () {
        return '1.25.0'
    }

    get imageNodes () {
        return ['fast_responder']
    }

    get author () {
        return {
            name: 'Jose Barcos',
            email: 'jose@endeavourai.co',
            website: 'https://openloopsai.co/jose'
        }
    }

    private agentContext (ctx: RunContext) {
        const agentIdentity = ctx.identity
        const productInfo = ctx.productInfo

        return {
            ...(agentIdentity && Object.keys(agentIdentity)?.length ? { agentIdentity } : {}),
            ...(productInfo && Object.keys(productInfo)?.length ? { productInfo } : {}),
            ...(ctx.appContext ? { app_context: ctx.appContext } : {}),
        }
    }

    private conversation (ctx: RunContext) {
        return {
            ...(ctx.summary ? { conversation_summary: ctx.summary } : {}),
            ...(ctx.files ? { files: ctx.files } : {}),
            ...(ctx.memory ? { memory: ctx.memory } : {}),
            ...(ctx.history?.length ? { chat_history: ctx.history } : {}),
        }
    }

    private context (ctx: RunContext) {
        return {
            ...this.agentContext(ctx),
            ...this.conversation(ctx),
        }
    }

    private async fastResponder (ctx: RunContext, harness: Harness): Promise<void> {
        if (harness.executionMode === 'autonomous' || ctx.source === 'fork') {
            harness.setNextNode(this.nodes.reasoning_engine)
            return
        }

        const result = await fastResponder.run({
            ...ctx.skillParams,
            ...(ctx.attachments ? { input: { attachments: attachmentRefs(ctx.attachments) } } : {}),
            ...(ctx.images ? { images: ctx.images } : {}),
            contextInjection: {
                ...this.agentContext(ctx),
                ...this.conversation(ctx),
                ...(ctx.chat.title ? {} : { needs_title: true }),
            },
        })

        ctx.chat.state?.setLanguage(result.detected_language)
        ctx.chat.setTitle(result.title)
        await harness.updateMemory(result, { fromUser: !ctx.images, delivered: result.can_answer })

        if (!result.can_answer) {
            const activity = cleanActivity(result.activity)
            if (activity) ctx.chat.state?.setCurrentActivity(activity)

            harness.setNextNode(this.nodes.reasoning_engine)
        } else {
            ctx.chat.state?.setStatus(AgentStatus.IDLE)
            harness.setNextNode(this.nodes.fast_responder)
            harness.reply(result.answer ?? '')
        }
    }

    private async reasoningEngine (ctx: RunContext, harness: Harness): Promise<void> {
        const task = ctx.task ?? ctx.chat.createTask(ctx.currentMessage)
        task.answerQuestion(withAttachmentNames(ctx.currentMessage, ctx.attachments))

        const idle = idleTurns(task)
        const stalled = idle.turns >= this.stopAfterIdleTurns
        const cause = idle.failed === idle.turns ? 'every call failed' : idle.failed ? 'the calls failed or repeated calls that had already given the same result' : 'every call repeated one that had already given the same result'
        const warning = idle.turns >= this.warnAfterIdleTurns && !stalled
            ? `You made no progress in your last ${idle.turns} turns: ${cause}. Do not repeat what already gave the same result: use what it returned, change the approach, or tell the user what is missing.`
            : undefined
        const stopReason = stalled ? `The last ${idle.turns} turns brought nothing new: ${cause}` : undefined
        const lastCompletedTask = ctx.chat.lastCompletedTask()
        const catalog = await harness.toolCatalog()

        const notice = {
            ...(warning ? { warning } : {}),
            ...(task.known ? { known: task.known } : {}),
            ...(task.schemas ? { schemas: task.schemas } : {}),
            ...(stopReason ? { stop_reason: stopReason } : {}),
        }
        await harness.fitHistory(task)

        const history = task.history(notice)
        const startedAt = new Date()

        const result = await reasoningEngine.run({
            ...ctx.skillParams,
            callRef: { ...ctx.skillParams.callRef, taskId: task.id, turn: task.nextTurn },
            thinking: ctx.thinkingEffort,
            history,
            ...(ctx.attachments ? { input: { attachments: ctx.attachments } } : {}),
            tools: catalog.tools,
            contextInjection: {
                ...this.context(ctx),
                ...catalog.context,
                ...(harness.executionMode === 'autonomous' ? { execution_mode: 'autonomous' } : {}),
                ...(lastCompletedTask ? { last_completed_task: { goal: lastCompletedTask.goal, summary: lastCompletedTask.summary } } : {}),
            },
        })

        const durationMs = Date.now() - startedAt.getTime()

        if (result.opening) task.opening = result.opening

        const language = typeof result.language === 'string' ? result.language.trim().toLowerCase() : ''
        if (/^[a-z]{2}$/.test(language)) ctx.chat.state?.setLanguage(language)

        const { rawText, ...callInfo } = result.callInfo

        const activity = cleanActivity(result.activity)

        if (activity) ctx.chat.state?.setCurrentActivity(activity)

        task.addTurn({ ...result, activity }, {
            author: 'reasoning_engine',
            declaredTools: catalog.tools.map(tool => tool.name),
            invoker: findInvoker(catalog.tools),
            notJson: Boolean(rawText),
            meta: { ...callInfo, rawResponse: rawText, loopVersion: this.version, executionMode: harness.executionMode, costInUsd: result.costInUsd, blocks: callInfo.blocks > 1 ? callInfo.blocks : undefined, answerId: ctx.answerId, startedAt, durationMs, openloopsVersion: OPENLOOPS_VERSION, harness: history.length ? structuredClone(notice) : undefined },
        })

        await harness.updateMemory(result, { delivered: Array.isArray(result.actions) && result.actions.some(action => action?.tool === HarnessTool.RESPOND) })

        if (stopReason) {
            const answer = task.forceAnswer(`I could not finish the task: ${stopReason}.`)
            harness.reply(answer)
            task.summary = answer
            ctx.chat.failTask(task.id)
            ctx.chat.state?.setStatus(AgentStatus.IDLE)
            harness.setNextNode(this.nodes.fast_responder)
            return
        }

        harness.setNextNode(this.nodes.action_engine)
    }

    private async actionEngine (ctx: RunContext, harness: Harness): Promise<void> {
        const task = ctx.task!

        const ready = task.readyActions
        const blocked = ready.filter(action => harness.requiresApproval(action))
        const runnable = ready.filter(action => !blocked.includes(action))

        if (runnable.length) {
            await Promise.all(runnable.map(action => harness.runAction(action, { blockDuplicates: BLOCK_DUPLICATES })))
        }

        if (blocked.length) {
            await harness.requestApproval(blocked, { resumeAt: this.nodes.action_engine })
            return
        }

        const question = task.pendingQuestion

        if (question) {
            const answer = await harness.answerQuestion(question)

            if (answer !== undefined && task.answerQuestion(answer, { automatic: true })) {
                harness.setNextNode(this.nodes.reasoning_engine)
                return
            }

            ctx.chat.state?.setStatus(AgentStatus.AWAITING_USER_INPUT)
            harness.setNextNode(this.nodes.reasoning_engine)
            harness.reply(question)
            return
        }

        const answer = task.pendingAnswer

        if (answer !== undefined) {
            const warned = new Set(opaqueIdentifiers(task.rejectedAnswerTexts).map(id => id.toLowerCase()))
            const invented = (await ungroundedIdentifiers(task, harness.workspace, [answer])).filter(id => !warned.has(id.toLowerCase()))

            if (invented.length) {
                task.rejectAnswer(`Your answer cites the identifier${invented.length > 1 ? 's' : ''} ${invented.map(id => `"${id}"`).join(', ')}, which ${invented.length > 1 ? 'were' : 'was'} ${UNGROUNDED_PHRASE}. Do not state values you did not get from a result or from the user: remove ${invented.length > 1 ? 'them' : 'it'}, or obtain ${invented.length > 1 ? 'them' : 'it'} with a tool, and answer again.`)
                harness.setNextNode(this.nodes.reasoning_engine)
                return
            }

            task.deliverAnswer()
            harness.reply(answer)
            ctx.chat.completeTask(task.id, answer)
            ctx.chat.state?.setStatus(AgentStatus.IDLE)
            harness.setNextNode(this.nodes.fast_responder)
            return
        }

        harness.setNextNode(this.nodes.reasoning_engine)
    }
}
