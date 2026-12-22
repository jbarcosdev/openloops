/**
 * Most forks one call can create. The use case that registered 200 invoices is the largest one measured, so the default leaves room for five times that.
 * It is not a limit of the database: it stops a model that sends a list without end. A consumer that needs more raises it with `forks.maxPerGroup`.
 */
export const DEFAULT_MAX_FORKS_PER_GROUP = 1000

/** Longest key of an element. A key is the id of the element in the consumer (a file id, or a sha256 in hexadecimal that has 64 characters), so this leaves room for a compound key. */
export const MAX_FORK_KEY_CHARS = 200

/** Forks of one parent chat that run at the same time. One is the most predictable choice. The real ceiling is set by the rate limits of the model provider and of the external system the forks call, which has to be measured for each consumer. */
export const DEFAULT_MAX_CONCURRENT_FORKS = 1

/** Failed attempts after which a fork is left as failed. A retry is only made for the errors that the harness marks as retryable (a rate limit, a provider error), so one retry bounds the waste. It is a choice, not a measurement. */
export const DEFAULT_MAX_FORK_ATTEMPTS = 2

/** How long a fork stays reserved for a worker that stops renewing it, in milliseconds. Same value and same reasoning as `DEFAULT_RUN_LEASE_MS` of the chats, which the fork also renews every third of it. */
export const DEFAULT_FORK_LEASE_MS = 60_000

/** Characters of the answer of a fork that are kept in its record. The parent reads a table of results, so it is short: the same size as the preview of the output of an action (`PREVIEW_CHARS`). The whole answer stays in the chat of the fork. */
export const FORK_RESULT_CHARS = 500

/** Message that wakes a fork which stopped before finishing, when no one wrote an answer for it. */
export const FORK_CONTINUE_MESSAGE = 'Continue where you left off. The previous attempt stopped before finishing.'

/** Pending forks read in one pass to find one whose parent has room. */
export const FORK_SCAN_LIMIT = 50

/** Time between two passes of the worker of the forks, in milliseconds. A fork that finishes or asks wakes the worker through `nudge`, so this only sets how late the worker notices a change made by another process (a reply, a group started in another instance). It is a choice, shorter than the minute of the automations runner because a person may be waiting for the answer of a fork. */
export const DEFAULT_FORK_TICK_MS = 5000
