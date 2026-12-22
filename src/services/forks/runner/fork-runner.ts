import { randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { Logger, reportError, Actor, ActorLike, RequestContext } from 'nanosaas/common'
import { profileOf } from 'nanosaas/users'
import { AGENT_ERROR_CODES, Agent, AgentOptions, McpRunOptions, RunLimit, RunLimitReason } from '@harness/agent'
import { AgiLoop } from '@loops/agi/loop'
import { createChat, getChatById } from '@services/chats'
import { Chat } from '@services/chats/entities/chat.entity'
import { ForkError, ForkProps, ForkStatus } from '../entities'
import { ForkRepository } from '../repositories'
import { buildForkEventMessage, pickEvents } from '../utils/event-message'
import { ForkNotification, ForkNotificationType, registerForkNotificationTypes, sendForkNotification } from '../utils/notifications'
import { forkScope } from '../utils/runner-scope'
import { DEFAULT_FORK_LEASE_MS, DEFAULT_FORK_TICK_MS, DEFAULT_MAX_CONCURRENT_FORKS, DEFAULT_MAX_FORK_ATTEMPTS, FORK_CONTINUE_MESSAGE, FORK_RESULT_CHARS, FORK_SCAN_LIMIT, WAKE_PARENTS_PER_PASS } from '../utils/settings'

const PAUSED_STATUSES = ['awaiting_user_confirmation', 'awaiting_user_input']

const EXPIRED_LEASE: ForkError = { code: 'FORK_LEASE_EXPIRED', message: 'The worker of the fork stopped before it finished' }

const GROUP_COST_LIMIT: ForkError = { code: 'FORK_GROUP_COST_LIMIT', message: 'The forks of this conversation reached their cost limit' }

const EXPIRED_SCAN_LIMIT = 100

/** Forks with news read in one pass of `wake`. Each parent is woken once per pass with at most 20 of them listed, so this bounds the work of one tick, and the rest are read on the next. */
const WAKE_SCAN_LIMIT = 500

const shuffle = <T>(items: T[]): T[] => items.map(item => ({ item, order: Math.random() })).sort((a, b) => a.order - b.order).map(({ item }) => item)

export interface ForkContext {
    fork: ForkProps
    actor: ActorLike
}

export type ForkAgentConfig = Partial<AgentOptions> | ((context: ForkContext) => Partial<AgentOptions> | Promise<Partial<AgentOptions>>)

export type ForkRunConfig = (context: ForkContext) => McpRunOptions | Promise<McpRunOptions>

export interface ForkSettled {
    fork: ForkProps
    chat?: Chat
}

export interface ForkClaim {
    fork: ForkProps
    holder: string
}

export interface ForkRunnerOptions {
    agent?: ForkAgentConfig
    run?: ForkRunConfig
    maxConcurrent?: number
    maxConcurrentRuns?: number
    maxAttempts?: number
    maxCostUsd?: number
    maxGroupCostUsd?: number
    leaseMs?: number
    intervalMs?: number
    workerId?: string
    launch?: (claim: ForkClaim) => void | Promise<void>
    onSettled?: (event: ForkSettled) => void | Promise<void>
    notify?: false | ((notification: ForkNotification) => void | Promise<void>)
}

export interface AdvanceParams {
    parentChatId?: string
    deadline?: Date
}

interface Outcome {
    status: ForkStatus
    costUsd: number
    result?: string
    question?: string
    error?: ForkError
    retryable?: boolean
    chat?: Chat
}

const newWorkerId = (): string => `${hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`

const compact = (text?: string): string | undefined => text?.trim().slice(0, FORK_RESULT_CHARS) || undefined

export class ForkRunner {
    readonly workerId: string

    private readonly logger = new Logger()
    private readonly repository = new ForkRepository()
    private readonly inFlight = new Set<Promise<void>>()
    private readonly maxConcurrent: number
    private readonly maxAttempts: number
    private readonly leaseMs: number
    private looping = false
    private ticking?: Promise<void>
    private resolveSleep?: () => void

    constructor (private readonly options: ForkRunnerOptions = {}) {
        this.workerId = options.workerId ?? newWorkerId()
        if (options.notify !== false) registerForkNotificationTypes()
        this.maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT_FORKS
        this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_FORK_ATTEMPTS
        this.leaseMs = options.leaseMs ?? DEFAULT_FORK_LEASE_MS

        if (!(Number.isInteger(this.maxConcurrent) && this.maxConcurrent >= 1)) throw new Error('[FORKS] maxConcurrent must be an integer of at least 1')
        if (!(Number.isInteger(this.maxAttempts) && this.maxAttempts >= 1)) throw new Error('[FORKS] maxAttempts must be an integer of at least 1')
        if (!(Number.isInteger(this.leaseMs) && this.leaseMs >= 3)) throw new Error('[FORKS] leaseMs must be an integer of at least 3')
        if (options.intervalMs !== undefined && !(Number.isInteger(options.intervalMs) && options.intervalMs >= 1)) throw new Error('[FORKS] intervalMs must be an integer of at least 1')
        if (options.maxCostUsd !== undefined && !(Number.isFinite(options.maxCostUsd) && options.maxCostUsd > 0)) throw new Error('[FORKS] maxCostUsd must be a number greater than 0')
        if (options.maxGroupCostUsd !== undefined && !(Number.isFinite(options.maxGroupCostUsd) && options.maxGroupCostUsd > 0)) throw new Error('[FORKS] maxGroupCostUsd must be a number greater than 0')
    }

    start (): void {
        if (this.looping) return

        this.looping = true
        void this.loop()
    }

    nudge (): void {
        this.resolveSleep?.()
    }

    async stop (): Promise<void> {
        this.looping = false
        this.resolveSleep?.()

        await this.ticking
        await Promise.allSettled([...this.inFlight])
    }

    async tick (): Promise<void> {
        for (const claim of await this.claim()) this.dispatch(claim)

        await this.wake()
    }

    private async loop (): Promise<void> {
        while (this.looping) {
            this.ticking = this.tick().catch(async error => {
                this.logger.error({ error: error?.message ?? error }, '[FORKS] The worker failed to look for forks')
                await reportError(error, { source: 'agent', stage: 'forks_tick' })
            })

            await this.ticking

            if (!this.looping) break

            await new Promise<void>(resolve => {
                const timer = setTimeout(resolve, this.options.intervalMs ?? DEFAULT_FORK_TICK_MS)

                this.resolveSleep = () => { clearTimeout(timer); resolve() }
            })
        }
    }

    get running (): number {
        return this.inFlight.size
    }

    async claim (params: AdvanceParams & { limit?: number, now?: Date } = {}): Promise<ForkClaim[]> {
        const now = params.now ?? new Date()
        const claims: ForkClaim[] = []

        await this.releaseExpired(now)

        const capacity = (params.limit ?? this.options.maxConcurrentRuns ?? Number.MAX_SAFE_INTEGER) - (this.options.launch ? 0 : this.inFlight.size)

        while (claims.length < capacity) {
            const claim = await this.claimOne(params.parentChatId, now)

            if (!claim) break

            claims.push(claim)
        }

        return claims
    }

    async advance (params: AdvanceParams = {}): Promise<{ claimed: number }> {
        let claimed = 0

        for (;;) {
            if (params.deadline && Date.now() >= params.deadline.getTime()) break

            const claims = await this.claim(params)

            claimed += claims.length

            for (const claim of claims) this.dispatch(claim, params.deadline)

            if (this.options.launch) break
            if (!claims.length && !this.inFlight.size) break

            await Promise.race([...this.inFlight])
        }

        await Promise.allSettled([...this.inFlight])

        return { claimed }
    }

    async execute (claim: ForkClaim, deadline?: Date): Promise<void> {
        const { holder } = claim
        const fork = claim.fork
        const id = String(fork._id)

        const heartbeat = setInterval(() => {
            this.repository.renew(id, holder, new Date(Date.now() + this.leaseMs), forkScope).catch(error => {
                this.logger.error({ error: error?.message ?? error, forkId: id }, '[FORKS] Failed to renew the lease of a fork')
            })
        }, Math.max(Math.floor(this.leaseMs / 3), 1))

        let outcome: Outcome

        try {
            outcome = await this.runAgent(fork, holder, deadline)
        } catch (failure: any) {
            this.logger.error({ error: failure?.message ?? failure, forkId: id }, '[FORKS] A fork failed')
            await reportError(failure, { source: 'agent', stage: 'fork', forkId: id })
            outcome = { status: ForkStatus.FAILED, costUsd: 0, error: { code: failure?.code ?? 'FORK_ERROR', message: failure?.message ?? String(failure) }, retryable: true }
        } finally {
            clearInterval(heartbeat)
        }

        await this.settle(fork, holder, outcome)
    }

    private dispatch (claim: ForkClaim, deadline?: Date): void {
        if (this.options.launch) {
            void Promise.resolve(this.options.launch(claim)).catch(error => this.logger.error({ error: error?.message ?? error, forkId: String(claim.fork._id) }, '[FORKS] A fork could not be launched, it will be reclaimed when its lease ends'))

            return
        }

        const tracked: Promise<void> = this.execute(claim, deadline)
            .catch(error => this.logger.error({ error: error?.message ?? error }, '[FORKS] A fork could not be completed'))
            .finally(() => this.inFlight.delete(tracked))

        this.inFlight.add(tracked)
    }

    private async claimOne (parentChatId: string | undefined, now: Date): Promise<ForkClaim | undefined> {
        const full = await this.fullParents(now)
        const stopped = new Set<string>()

        for (const candidate of await this.repository.findPending(parentChatId, FORK_SCAN_LIMIT, forkScope, [...full])) {
            const parent = String(candidate.parentChatId)

            if (full.has(parent) || stopped.has(parent)) continue

            if (await this.groupCostReached(parent)) {
                stopped.add(parent)
                await this.repository.cancelPending(parent, GROUP_COST_LIMIT, now, forkScope)

                continue
            }

            const { fork: claimed, full: noSlot } = await this.repository.claim(String(candidate._id), { holder: this.workerId, now, leaseMs: this.leaseMs, slots: this.maxConcurrent })

            if (noSlot) {
                full.add(parent)

                continue
            }

            if (!claimed) continue

            return { fork: { ...claimed, reply: candidate.reply, chatId: candidate.chatId ?? claimed.chatId }, holder: this.workerId }
        }

        return undefined
    }

    private async fullParents (now: Date): Promise<Set<string>> {
        const counts = await this.repository.runningCountsByParent(now, forkScope)

        return new Set(Object.entries(counts).filter(([, count]) => count >= this.maxConcurrent).map(([parent]) => parent))
    }

    private async groupCostReached (parentChatId: string): Promise<boolean> {
        if (this.options.maxGroupCostUsd === undefined) return false

        return await this.repository.totalCost(parentChatId, forkScope) >= this.options.maxGroupCostUsd
    }

    async wake (params: { parentChatId?: string } = {}): Promise<{ woken: string[], busy: string[] }> {
        const news = await this.repository.parentsWithNews()
        const inOrder = (parents: string[]) => shuffle(params.parentChatId ? parents.filter(parent => parent === params.parentChatId) : parents)
        const questions = inOrder(news.questions)
        const candidates = [...questions, ...inOrder(news.finished.filter(parent => !questions.includes(parent)))].slice(0, WAKE_PARENTS_PER_PASS)
        const woken: string[] = []
        const busy: string[] = []

        for (const parentChatId of candidates) {
            const forks = await this.repository.findUnreported(parentChatId, WAKE_SCAN_LIMIT, forkScope)

            if (!forks.length) continue

            const counts = await this.repository.countByStatus(parentChatId, forkScope)
            const working = (counts[ForkStatus.PENDING] ?? 0) + (counts[ForkStatus.RUNNING] ?? 0)

            if (working > 0 && !forks.some(fork => fork.status === ForkStatus.AWAITING_PARENT)) continue

            const outcome = await this.wakeParent(parentChatId, forks, counts)

            if (outcome === 'woken') woken.push(parentChatId)
            if (outcome === 'busy') busy.push(parentChatId)
        }

        return { woken, busy }
    }

    private async wakeParent (parentChatId: string, forks: ForkProps[], counts: Partial<Record<ForkStatus, number>>): Promise<'woken' | 'busy' | 'skipped'> {
        const [first] = forks
        const owner = Actor.fromClaims({ userId: String(first.ownerId) })
        const profile = await profileOf(owner).catch(() => undefined)

        if (!profile || profile.disabledAt) return 'skipped'

        const actor = owner.withProfile(profile)
        const chat = await getChatById({ id: parentChatId, actor }).catch(() => undefined)

        if (!chat?._id) return 'skipped'
        if (chat.state?.status && PAUSED_STATUSES.includes(chat.state.status)) return 'busy'

        const events = pickEvents(forks)
        const configured = typeof this.options.agent === 'function' ? await this.options.agent({ fork: first, actor }) : this.options.agent ?? {}
        const agent = new Agent({ ...configured, loop: configured.loop ?? new AgiLoop() })
        const runOptions = await this.options.run?.({ fork: first, actor }) ?? {}

        const result = await agent.run({
            input: { message: buildForkEventMessage(events, counts), chatId: parentChatId, source: 'fork' },
            actor,
            ...runOptions,
            organizationId: runOptions.organizationId ?? (first.organizationId ? String(first.organizationId) : undefined),
            requestContext: RequestContext.fromJSON({ situation: { timezone: profile.preferences?.timezone?.ianaIdentifier } }),
        })

        if (result.errorCode === AGENT_ERROR_CODES.CHAT_BUSY) return 'busy'

        const reported = [...events.listed, ...events.completed].map(fork => String(fork._id))

        await this.repository.markReported(reported, new Date(), forkScope)

        if (result.error) {
            await reportError(new Error(result.error), { source: 'agent', stage: 'wakeParent', chatId: parentChatId })
            return 'skipped'
        }

        await this.notifyOwner(first, parentChatId, result.data as Chat | undefined)

        return 'woken'
    }

    private async notifyOwner (fork: ForkProps, parentChatId: string, chat?: Chat): Promise<void> {
        if (this.options.notify === false) return

        try {
            const counts = await this.repository.countByStatus(parentChatId, forkScope)
            const userId = String(fork.ownerId)
            const paused = chat?.state?.status && PAUSED_STATUSES.includes(chat.state.status)
            const stopped = !(counts[ForkStatus.PENDING] || counts[ForkStatus.RUNNING] || counts[ForkStatus.AWAITING_PARENT])
            const failed = counts[ForkStatus.FAILED] ?? 0
            const done = counts[ForkStatus.COMPLETED] ?? 0
            let notification: ForkNotification | undefined

            if (paused) notification = { type: ForkNotificationType.ATTENTION, userId, parentChatId, title: 'Your agent needs an answer', body: compact(chat?.lastAnswer) }
            else if (stopped) notification = { type: ForkNotificationType.FINISHED, userId, parentChatId, title: 'The forks finished', body: `${done} completed${failed ? `, ${failed} failed` : ''}` }

            if (!notification) return

            await (this.options.notify ?? sendForkNotification)(notification)
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[FORKS] The notification failed')
            await reportError(error, { source: 'agent', stage: 'notifyOwner', chatId: parentChatId })
        }
    }

    private async releaseExpired (now: Date): Promise<void> {
        for (const fork of await this.repository.findExpired(now, EXPIRED_SCAN_LIMIT, forkScope)) {
            const exhausted = (fork.attempts ?? 0) + 1 >= this.maxAttempts

            const released = await this.repository.releaseExpired(fork, exhausted
                ? { status: ForkStatus.FAILED, error: EXPIRED_LEASE, finishedAt: now }
                : { status: ForkStatus.PENDING }, forkScope)

            if (released && exhausted) await this.notify({ fork: released })
        }
    }

    private async runAgent (fork: ForkProps, holder: string, deadline?: Date): Promise<Outcome> {
        const owner = Actor.fromClaims({ userId: String(fork.ownerId) })
        const profile = await profileOf(owner).catch(() => undefined)

        if (!profile) return { status: ForkStatus.FAILED, costUsd: 0, error: { code: 'OWNER_NOT_FOUND', message: 'The owner of the fork does not exist' } }
        if (profile.disabledAt) return { status: ForkStatus.FAILED, costUsd: 0, error: { code: 'OWNER_DISABLED', message: 'The owner of the fork is disabled' } }

        const actor = owner.withProfile(profile)
        const configured = typeof this.options.agent === 'function' ? await this.options.agent({ fork, actor }) : this.options.agent ?? {}
        const loop = configured.loop ?? new AgiLoop()
        const agent = new Agent({ ...configured, loop })
        const runOptions = await this.options.run?.({ fork, actor }) ?? {}
        const organizationId = runOptions.organizationId ?? (fork.organizationId ? String(fork.organizationId) : undefined)

        let chatId = fork.chatId ? String(fork.chatId) : undefined

        if (!chatId) {
            const draft = Chat.withDefaults(loop.name, organizationId, String(fork.parentChatId))
            draft.setTitle(fork.key)
            draft.settings?.setExecutionMode('autonomous')

            const created = await createChat({ payload: draft.toJSON(), organizationId, actor })
            chatId = String(created?._id)

            await this.repository.attachChat(String(fork._id), holder, chatId, forkScope)
        }

        const runLimit: RunLimit = { ...(this.options.maxCostUsd !== undefined ? { maxCostUsd: this.options.maxCostUsd } : {}), ...(deadline ? { deadline } : {}) }

        const result = await agent.run({
            input: { message: fork.chatId ? fork.reply ?? FORK_CONTINUE_MESSAGE : fork.message as string, chatId, ...(!fork.chatId && fork.fileIds?.length ? { attachments: fork.fileIds.map(fileId => ({ fileId: String(fileId) })) } : {}) },
            options: { executionMode: 'autonomous' },
            actor,
            ...runOptions,
            ...(fork.approvedTools?.length ? { approvedTools: fork.approvedTools } : {}),
            organizationId,
            ...(Object.keys(runLimit).length ? { runLimit } : {}),
            requestContext: RequestContext.fromJSON({ situation: { timezone: profile.preferences?.timezone?.ianaIdentifier } }),
        })

        const costUsd = result.spentUsd ?? 0
        const chat = result.data as Chat | undefined
        const state = chat?.state

        if (result.runLimit?.reason === RunLimitReason.DEADLINE) return { status: ForkStatus.PENDING, costUsd, chat }
        if (result.error) return { status: ForkStatus.FAILED, costUsd, chat, retryable: state?.lastError?.isRetryable ?? true, error: { code: result.errorCode ?? state?.lastError?.code ?? 'AGENT_RUN_FAILED', message: result.error } }
        if (state?.status === 'failed') return { status: ForkStatus.FAILED, costUsd, chat, retryable: state.lastError?.isRetryable ?? false, error: { code: state.lastError?.code ?? 'AGENT_RUN_FAILED', message: state.lastError?.message ?? 'The run failed' } }
        if (state?.status && PAUSED_STATUSES.includes(state.status)) return { status: ForkStatus.AWAITING_PARENT, costUsd, chat, question: compact(chat?.lastAnswer) }

        const blocked = (chat?.tasks.length ?? 0) === 0 && chat?.messages?.at(-1)?.source === 'harness'

        if (blocked) return { status: ForkStatus.FAILED, costUsd, chat, error: { code: 'BLOCKED_BY_GUARDRAIL', message: chat?.lastAnswer ?? 'The instructions were blocked by a guardrail' } }

        return { status: ForkStatus.COMPLETED, costUsd, chat, result: compact(chat?.lastAnswer) }
    }

    private async settle (fork: ForkProps, holder: string, outcome: Outcome): Promise<void> {
        const now = new Date()
        const failed = outcome.status === ForkStatus.FAILED
        const retry = failed && outcome.retryable && (fork.attempts ?? 0) + 1 < this.maxAttempts
        const status = retry ? ForkStatus.PENDING : outcome.status
        const finished = status === ForkStatus.COMPLETED || status === ForkStatus.FAILED

        const settled = await this.repository.settle(String(fork._id), holder, {
            set: {
                status,
                ...(finished ? { finishedAt: now } : {}),
                ...(outcome.result ? { result: outcome.result } : {}),
                ...(outcome.question ? { question: outcome.question } : {}),
                ...(failed && outcome.error ? { error: outcome.error } : {}),
            },
            unset: { ...(status === ForkStatus.COMPLETED ? { error: '' as const, question: '' as const } : {}), ...(status === ForkStatus.AWAITING_PARENT ? { reportedAt: '' as const } : {}) },
            costUsd: outcome.costUsd,
            failedAttempt: failed,
        }, forkScope)

        if (settled && status !== ForkStatus.PENDING) await this.notify({ fork: settled, chat: outcome.chat })
    }

    private async notify (event: ForkSettled): Promise<void> {
        this.nudge()

        if (!this.options.onSettled) return

        try {
            await this.options.onSettled(event)
        } catch (error: any) {
            this.logger.error({ error: error?.message ?? error }, '[FORKS] The onSettled callback failed')
            await reportError(error, { source: 'agent', stage: 'onSettled' })
        }
    }
}

export function createForkRunner (options: ForkRunnerOptions = {}): ForkRunner {
    return new ForkRunner(options)
}
