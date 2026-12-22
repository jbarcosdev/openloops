/**
 * Most forks one call can create. The use case that registered 200 invoices is the largest one measured, so the default leaves room for five times that.
 * It is not a limit of the database: it stops a model that sends a list without end. A consumer that needs more raises it with `forks.maxPerGroup`.
 */
export const DEFAULT_MAX_FORKS_PER_GROUP = 1000

/** Longest key of an element. A key is the id of the element in the consumer (a file id, or a sha256 in hexadecimal that has 64 characters), so this leaves room for a compound key. */
export const MAX_FORK_KEY_CHARS = 200
