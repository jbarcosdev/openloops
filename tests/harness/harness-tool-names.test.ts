import { Tool } from '@tools/tool'
import { HARNESS_TOOL_PREFIX, HarnessTool, assertToolName } from '@tools/harness-tool'
import { NATIVE_TOOLS } from '@harness/native-tools'
import { createFileTools } from '@harness/file-tools'
import { createForkTools } from '@harness/fork-tools'
import { NATIVE_TOOL_NAMES } from '@services/tasks/entities/agent-task.entity'
import { reasoningEngine } from '@loops/agi/skills/reasoning-engine'
import { MemoryFileStorage, useHarness } from '../support'

const OLD_NAMES = ['search_tools', 'read_context', 'search_in_context', 'save_context', 'ask_user', 'start_forks', 'check_forks', 'reply_to_fork', 'cancel_forks', 'list_files', 'read_file']
const bare = (name: string) => new RegExp(`(?<![\\w])${name}(?![\\w])`)
const stale = (text: string) => [...OLD_NAMES.filter(name => bare(name).test(text)), ...(/(?<![\w])respond (action|tool)/.test(text) ? ['respond'] : [])]

const own = (name: string) => new Tool({ name, description: 'A tool of the consumer', parameters: { type: 'object', properties: {}, required: [] }, handler: async () => ({ data: {} }) })

describe('the names of the harness tools', () => {
    const env = useHarness()
    const harnessTools = (): Tool[] => [
        ...createForkTools({}, { actor: () => env.user, chatId: () => undefined, organizationId: () => undefined, depth: async () => 0, tools: () => [] }),
        ...createFileTools({ actor: () => env.user, organizationId: async () => undefined, link: () => undefined, text: async () => '' }),
    ]

    it('all start with the reserved prefix and are unique', () => {
        const names = Object.values(HarnessTool)

        expect(names.every(name => name.startsWith(HARNESS_TOOL_PREFIX))).toBe(true)
        expect(new Set(names).size).toBe(names.length)
    })

    it('are the ones that the harness declares', () => {
        expect(NATIVE_TOOLS.map(tool => tool.name).sort()).toEqual([...NATIVE_TOOL_NAMES].sort())
        expect(harnessTools().map(tool => tool.name).sort()).toEqual([HarnessTool.CANCEL_FORKS, HarnessTool.CHECK_FORKS, HarnessTool.LIST_FILES, HarnessTool.READ_FILE, HarnessTool.REPLY_TO_FORK, HarnessTool.START_FORKS].sort())
        expect([...NATIVE_TOOLS.map(tool => tool.name), ...harnessTools().map(tool => tool.name)].every(name => Object.values<string>(HarnessTool).includes(name))).toBe(true)
    })

    it('are the only names that the prompt and the descriptions of the tools use', () => {
        const texts = [JSON.stringify(reasoningEngine), JSON.stringify(NATIVE_TOOLS), JSON.stringify(harnessTools().map(tool => ({ description: tool.description, parameters: tool.parameters })))]

        expect(texts.flatMap(stale)).toEqual([])
    })

    it('are checked against the tools of the consumer', () => {
        expect(() => assertToolName('read_file', [])).not.toThrow()
        expect(() => assertToolName('harness_anything', [])).toThrow('reserved')
        expect(() => assertToolName('lookup', ['lookup'])).toThrow('two tools named "lookup"')
    })

    it('are refused as names of the tools of the consumer, when the agent starts and when a tool is added', () => {
        expect(() => env.agent([own('harness_read_file')])).toThrow('reserved')
        expect(() => env.agent([own('lookup'), own('lookup')])).toThrow('two tools named "lookup"')
        expect(() => env.agent([own('read_file'), own('list_files')], [], { files: { storage: new MemoryFileStorage() } })).not.toThrow()
        expect(() => env.agent().addTool(own('harness_respond'))).toThrow('reserved')
        expect(() => env.agent([own('lookup')]).addTool(own('lookup'))).toThrow('two tools named "lookup"')

        const once = own('lookup')
        const agent = env.agent([once])
        agent.addTool(once)
        expect(agent.tools.filter(tool => tool.name === 'lookup')).toHaveLength(1)
    })
})
