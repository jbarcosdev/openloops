import { randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { Logger, reportError, Actor, ActorLike, RequestContext } from 'nanosaas/common'
import { profileOf } from 'nanosaas/users'
import { Agent, AgentOptions, McpRunOptions } from '@harness/agent'
import { AgiLoop } from '@loops/agi/loop'
import { createChat } from '@services/chats'
import { Chat } from '@services/chats/entities/chat.entity'
import { AutomationProps, AutomationRunError, AutomationRunProps, AutomationRunStatus } from '../entities'
import { buildMessage } from '../utils/event-message'
import { leaseMs as defaultLeaseMs, pollIntervalMs as defaultPollIntervalMs } from '../utils/settings'
import { ClaimDueAutomationsUseCase } from '../use-cases/claim-due-automations.use-case'
import { ClaimQueuedAutomationRunsUseCase } from '../use-cases/claim-queued-automation-runs.use-case'
import { StartAutomationRunUseCase } from '../use-cases/start-automation-run.use-case'
import { FinishAutomationRunUseCase } from '../use-cases/finish-automation-run.use-case'
import { AttachAutomationRunChatUseCase } from '../use-cases/attach-automation-run-chat.use-case'
import { RenewAutomationLeaseUseCase } from '../use-cases/renew-automation-lease.use-case'
import { SyncAutomationRunsUseCase } from '../use-cases/sync-automation-runs.use-case'
import { Scope } from 'nanosaas/db'

const DEFAULT_MAX_CONCURRENT_RUNS = 3
const DEFAULT_STOP_TIMEOUT_MS = 30000
const PAUSED_STATUSES = ['awaiting_user_confirmation', 'awaiting_user_input']

export interface AutomationContext {
	automation: AutomationProps
	actor: ActorLike
}

export type AutomationAgentConfig = Partial<AgentOptions> | ((context: AutomationContext) => Partial<AgentOptions> | Promise<Partial<AgentOptions>>)

export type AutomationRunConfig = (context: AutomationContext) => McpRunOptions | Promise<McpRunOptions>

export interface AutomationRunFinished {
	automation: AutomationProps
	run: AutomationRunProps
	chat?: Chat
}

export interface AutomationRunnerOptions {
	agent?: AutomationAgentConfig
	run?: AutomationRunConfig
	intervalMs?: number
	leaseMs?: number
	maxConcurrentRuns?: number
	stopTimeoutMs?: number
	workerId?: string
	onRunFinished?: (event: AutomationRunFinished) => void | Promise<void>
}

const newWorkerId = (): string => `${hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`

export class AutomationRunner {
	readonly workerId: string

	private readonly logger = new Logger()
	private readonly inFlight = new Set<Promise<void>>()
	private running = false
	private timer?: NodeJS.Timeout
	private ticking?: Promise<void>
	private resolveSleep?: () => void

	constructor (private readonly options: AutomationRunnerOptions = {}) {
		this.workerId = options.workerId ?? newWorkerId()
	}

	start (): void {
		if (this.running) return

		this.running = true
		void this.loop()
	}

	wake (): void {
		this.resolveSleep?.()
	}

	async stop (): Promise<void> {
		this.running = false
		if (this.timer) clearTimeout(this.timer)
		this.resolveSleep?.()

		await this.ticking

		const pending = Promise.allSettled([...this.inFlight])
		const timeoutMs = this.options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS
		let timer: NodeJS.Timeout | undefined

		await Promise.race([pending, new Promise(resolve => { timer = setTimeout(resolve, timeoutMs) })])
		clearTimeout(timer)
	}

	async tick (): Promise<void> {
		const capacity = (this.options.maxConcurrentRuns ?? DEFAULT_MAX_CONCURRENT_RUNS) - this.inFlight.size

		try {
			await new SyncAutomationRunsUseCase().execute({})
		} catch (error: any) {
			this.logger.error({ error: error?.message ?? error }, '[AUTOMATIONS] Failed to sync the open runs')
			await reportError(error, { source: 'automations', stage: 'sync' })
		}

		if (capacity <= 0) return

		const data = await new ClaimDueAutomationsUseCase().execute({ workerId: this.workerId, limit: capacity, leaseMs: this.options.leaseMs ?? defaultLeaseMs() })

		for (const { automation, run } of data.skipped) await this.notify({ automation, run })

		for (const { automation, run } of data.claimed) this.track(this.execute(automation, run))

		const remaining = capacity - data.claimed.length
		if (remaining <= 0) return

		const queued = await new ClaimQueuedAutomationRunsUseCase().execute({ workerId: this.workerId, limit: remaining, leaseMs: this.options.leaseMs ?? defaultLeaseMs() })

		for (const { automation, run } of queued.skipped) await this.notify({ automation, run })

		for (const { automation, run } of queued.claimed) this.track(this.execute(automation, run))
	}

	async runNow (params: { automationId: string, actor?: ActorLike, scope?: Scope }): Promise<{ run: AutomationRunProps }> {
		const data = await new StartAutomationRunUseCase().execute({ automationId: params.automationId, actor: params.actor, scope: params.scope, workerId: this.workerId, leaseMs: this.options.leaseMs ?? defaultLeaseMs() })

		this.track(this.execute(data.automation, data.run))

		return { run: data.run }
	}

	private async loop (): Promise<void> {
		while (this.running) {
			this.ticking = this.tick().catch(async error => {
				this.logger.error({ error: error?.message ?? error }, '[AUTOMATIONS] The worker failed to check the due automations')
				await reportError(error, { source: 'automations', stage: 'tick' })
			})

			await this.ticking

			if (!this.running) break

			await new Promise<void>(resolve => {
				this.resolveSleep = resolve
				this.timer = setTimeout(resolve, this.options.intervalMs ?? defaultPollIntervalMs())
			})
		}
	}

	private track (execution: Promise<void>): void {
		const tracked: Promise<void> = execution
			.catch(error => this.logger.error({ error: error?.message ?? error }, '[AUTOMATIONS] A run could not be completed'))
			.finally(() => this.inFlight.delete(tracked))
		this.inFlight.add(tracked)
	}

	private async execute (automation: AutomationProps, run: AutomationRunProps): Promise<void> {
		const leaseMs = this.options.leaseMs ?? defaultLeaseMs()
		const automationId = String(automation._id)
		const runId = String(run._id)

		const heartbeat = setInterval(() => {
			new RenewAutomationLeaseUseCase().execute({ automationId, workerId: this.workerId, leaseMs }).catch(error => {
				this.logger.error({ error: error?.message ?? error, automationId }, '[AUTOMATIONS] Failed to renew the lease of an automation')
			})
		}, Math.max(Math.floor(leaseMs / 3), 1000))

		let status: Extract<AutomationRunStatus, 'completed' | 'paused' | 'failed'> = 'failed'
		let error: AutomationRunError | undefined
		let chat: Chat | undefined

		try {
			const outcome = await this.runAgent(automation, run)

			status = outcome.status
			error = outcome.error
			chat = outcome.chat
		} catch (failure: any) {
			error = { code: failure?.code ?? 'RUNNER_ERROR', message: failure?.message ?? String(failure) }
			this.logger.error({ error: error.message, automationId, runId }, '[AUTOMATIONS] A run failed')
			await reportError(failure, { source: 'automations', stage: 'run', automationId, runId })
		} finally {
			clearInterval(heartbeat)
		}

		const data = await new FinishAutomationRunUseCase().execute({ runId, workerId: this.workerId, status, error })

		await this.notify({ automation, run: data ?? run, chat })
	}

	private async runAgent (automation: AutomationProps, run: AutomationRunProps): Promise<{ status: 'completed' | 'paused' | 'failed', error?: AutomationRunError, chat?: Chat }> {
		const owner = Actor.fromClaims({ userId: String(automation.ownerId) })
		const profile = await profileOf(owner).catch(() => undefined)
		if (!profile) return { status: 'failed', error: { code: 'OWNER_NOT_FOUND', message: 'The owner of the automation does not exist' } }
		if (profile.disabledAt) return { status: 'failed', error: { code: 'OWNER_DISABLED', message: 'The owner of the automation is disabled' } }

		const actor = owner.withProfile(profile)

		const configured = typeof this.options.agent === 'function' ? await this.options.agent({ automation, actor }) : this.options.agent ?? {}
		const loop = configured.loop ?? new AgiLoop()
		const agent = new Agent({ ...configured, loop })

		const model = automation.modelProvider && automation.modelName ? { modelProvider: automation.modelProvider, modelName: automation.modelName } : {}

		const runOptions = await this.options.run?.({ automation, actor }) ?? {}
		const organizationId = runOptions.organizationId ?? (automation.organizationId ? String(automation.organizationId) : undefined)

		const draft = Chat.withDefaults(loop.name, organizationId)
		draft.setTitle(automation.name)
		draft.settings?.setExecutionMode('autonomous')
		if (model.modelProvider) draft.settings?.setModelProvider(model.modelProvider)
		if (model.modelName) draft.settings?.setModelName(model.modelName)

		const created = await createChat({ payload: draft.toJSON(), organizationId, actor })
		const chatId = String(created?._id)

		await new AttachAutomationRunChatUseCase().execute({ runId: String(run._id), chatId })

		const result = await agent.run({
			input: { message: buildMessage(automation.instructions as string, run.payload), chatId },
			options: { executionMode: 'autonomous', ...model },
			actor,
			...runOptions,
			organizationId,
			requestContext: RequestContext.fromJSON({ situation: { timezone: profile.preferences?.timezone?.ianaIdentifier } }),
		})

		const chat = result.data as Chat | undefined
		const state = chat?.state

		if (result.error) return { status: 'failed', error: { code: result.errorCode ?? state?.lastError?.code ?? 'AGENT_RUN_FAILED', message: result.error }, chat }
		if (state?.status === 'failed') return { status: 'failed', error: { code: state.lastError?.code ?? 'AGENT_RUN_FAILED', message: state.lastError?.message ?? 'The run failed' }, chat }
		if (state?.status && PAUSED_STATUSES.includes(state.status)) return { status: 'paused', chat }

		const blocked = (chat?.tasks.length ?? 0) === 0 && chat?.messages?.at(-1)?.source === 'harness'
		if (blocked) return { status: 'failed', error: { code: 'BLOCKED_BY_GUARDRAIL', message: chat?.lastAnswer ?? 'The instructions were blocked by a guardrail' }, chat }

		return { status: 'completed', chat }
	}

	private async notify (event: AutomationRunFinished): Promise<void> {
		if (!this.options.onRunFinished) return

		try {
			await this.options.onRunFinished(event)
		} catch (error: any) {
			this.logger.error({ error: error?.message ?? error }, '[AUTOMATIONS] The onRunFinished callback failed')
			await reportError(error, { source: 'automations', stage: 'onRunFinished' })
		}
	}
}

export function createAutomationRunner (options: AutomationRunnerOptions = {}): AutomationRunner {
	return new AutomationRunner(options)
}
