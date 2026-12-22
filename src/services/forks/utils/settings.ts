import { DEFAULT_MAX_INPUT_LENGTH } from '@common/constants/harness'

/**
 * Most forks one call can create. The use case that registered 200 invoices is the largest one measured, so the default leaves room for five times that.
 * It is not a limit of the database: it stops a model that sends a list without end. A consumer that needs more raises it with `forks.maxPerGroup`.
 */
export const DEFAULT_MAX_FORKS_PER_GROUP = 1000

/**
 * Most forks a parent chat can have in all its groups together. A group is limited, but a model (or an automation that wakes the parent again and again) could start groups without end, so this is the real ceiling of a conversation.
 * Five times the default group, so a job of 200 invoices can be started several times. A consumer that needs more raises it with `forks.maxPerParent`.
 */
export const DEFAULT_MAX_FORKS_PER_PARENT = 5000

/** Longest message of one fork, or answer to a fork. It is the default of `maxInputLength` of the agent (`DEFAULT_MAX_INPUT_LENGTH`): a longer one would be refused when the fork runs, so it is refused when it is saved. */
export const MAX_FORK_MESSAGE_CHARS = DEFAULT_MAX_INPUT_LENGTH

/** Characters of the messages of one group together. The instruction is copied into every fork, so the size of a group grows with its length times its elements: this stops 1000 forks with the longest message each (100 MB). 10 MB is ten times a job of 200 elements with a 5000 character instruction, a choice and not a measurement. */
export const MAX_GROUP_MESSAGE_CHARS = 10_000_000

/** Times a parent can answer the same fork. A fork that keeps asking and a parent that keeps answering would spend money for ever, so the next question after this many answers fails the fork. A choice, not a measurement: an element that needs more than five clarifications is not a job for a fork. */
export const MAX_FORK_ANSWERS = 5

/** Parents examined in one pass of `wake`, in random order, questions first. Each one costs a few queries, so this bounds the work of a tick and the random order keeps a parent that is not ready from hiding the others. */
export const WAKE_PARENTS_PER_PASS = 100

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
