import { AgentLoop, AgentStatus, Harness, RunContext } from '@harness/index'
import { findInvoker } from '@services/tasks/entities/agent-task.entity'
import { fastResponder } from '../shared/skills'
import { ungroundedIdentifiers, UNGROUNDED_PHRASE } from '@harness/utils/grounding'
import { reasoningEngine } from './skills/reasoning-engine'
import { cleanActivity } from '@harness/utils/activity'
import { attachmentRefs, withAttachmentNames } from '@harness/attachments'
import { OPENLOOPS_VERSION } from '@common/constants/version'

const MAX_TURNS = 20
const MAX_TOOL_CALLS = 40
const WARN_SAME_TOOL = 3
const MAX_SAME_TOOL = 6
const MAX_ANSWER_REJECTIONS = 1
const WARN_WORKSPACE_TURNS = 3
const MAX_WORKSPACE_TURNS = 7
const BLOCK_DUPLICATES = false

export class AgiLoop extends AgentLoop {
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
        return '1.20.0'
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
        if (harness.executionMode === 'autonomous') {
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

        const streak = task.sameToolStreak
        const exhausted = task.turnCount >= MAX_TURNS || task.toolCallCount >= MAX_TOOL_CALLS
        const workspaceTurns = task.workspaceStreak
        const stuck = streak.count >= MAX_SAME_TOOL
        const lost = workspaceTurns >= MAX_WORKSPACE_TURNS
        const warning = streak.count >= WARN_SAME_TOOL
            ? `You ran ${streak.name} ${streak.count} turns in a row. Do not repeat it with small rewordings: follow what its results suggest, change approach, or tell the user what is missing.`
            : workspaceTurns >= WARN_WORKSPACE_TURNS && !lost
                ? `You spent ${workspaceTurns} turns in a row only reading and saving notes. Stop handling data by hand: locate what you need with read_context using 'find', then act with a tool, or tell the user what is missing.`
                : undefined
        const stopReason = exhausted ? 'The task reached its limit of turns or tool calls' : stuck ? `The same tool (${streak.name}) was called ${streak.count} turns in a row without getting anywhere` : lost ? `${workspaceTurns} turns in a row went into reading and saving notes without running any tool` : undefined
        const lastCompletedTask = ctx.chat.lastCompletedTask()
        const catalog = await harness.toolCatalog()

        const notice = {
            budget: { turns_left: MAX_TURNS - task.turnCount, tool_calls_left: MAX_TOOL_CALLS - task.toolCallCount },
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

        await harness.updateMemory(result, { delivered: Array.isArray(result.actions) && result.actions.some(action => action?.tool === 'respond') })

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
            const invented = task.rejectedAnswers < MAX_ANSWER_REJECTIONS ? await ungroundedIdentifiers(task, harness.workspace, [answer]) : []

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
