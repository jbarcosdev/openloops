export const HARNESS_TOOL_PREFIX = 'harness_'

export enum HarnessTool {
    SEARCH_TOOLS = 'harness_search_tools',
    READ_CONTEXT = 'harness_read_context',
    SEARCH_IN_CONTEXT = 'harness_search_in_context',
    SAVE_CONTEXT = 'harness_save_context',
    ASK_USER = 'harness_ask_user',
    RESPOND = 'harness_respond',
    START_FORKS = 'harness_start_forks',
    CHECK_FORKS = 'harness_check_forks',
    REPLY_TO_FORK = 'harness_reply_to_fork',
    CANCEL_FORKS = 'harness_cancel_forks',
    LIST_FILES = 'harness_list_files',
    READ_FILE = 'harness_read_file',
}

export const isHarnessToolName = (name: string): boolean => name.startsWith(HARNESS_TOOL_PREFIX)

export function assertToolName (name: string, taken: string[]): void {
    if (isHarnessToolName(name)) throw new Error(`[AGENT] The tool name "${name}" is reserved: names that start with "${HARNESS_TOOL_PREFIX}" belong to the harness`)
    if (taken.includes(name)) throw new Error(`[AGENT] There are two tools named "${name}"`)
}
