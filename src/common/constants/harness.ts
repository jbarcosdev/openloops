/** Maximum characters accepted in a single user message unless `maxInputLength` is set. */
export const DEFAULT_MAX_INPUT_LENGTH = 100_000

/**
 * How long a chat stays reserved for a run that stops renewing it, in milliseconds. A run renews its reservation every third of this time,
 * so one missed renewal is tolerated, and a run that dies (a process killed, a function that timed out) leaves the chat blocked for at most this long.
 * It is a choice, not a measurement: it is short so that a person who retries after a crash waits a minute at most, and long enough to bridge a slow write to the database.
 */
export const DEFAULT_RUN_LEASE_MS = 60_000

/** Renewals of the reservation of a chat inside one lease. */
export const RUN_LEASE_RENEWALS = 3

/** Signature data used by the default input check. */
export const SIGNATURE = 'YkhwMWFpNTJiMjV1TG1OMGVHd3ZhWFppYUM1eGVXWnhMbXQyWTNRdmVXcHhkeTU2YkdwaExubHlkWGM9'

/** Reply sent when an input guard throws. The request is blocked instead of passing unchecked. */
export const GUARD_FAILURE_REPLY = 'The request could not be processed.'
