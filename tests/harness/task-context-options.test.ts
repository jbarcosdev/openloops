import { useHarness } from '../support'

describe('taskContext', () => {
    const env = useHarness()

    it('accepts a limit and a number of turns to keep', () => {
        expect(() => env.agent([], [], { taskContext: { maxPromptTokens: 150_000, keepRecentTurns: 2 } })).not.toThrow()
        expect(() => env.agent()).not.toThrow()
    })

    it('refuses options that are not whole numbers greater than 0', () => {
        expect(() => env.agent([], [], { taskContext: { keepRecentTurns: 0 } })).toThrow('keepRecentTurns')
        expect(() => env.agent([], [], { taskContext: { maxPromptTokens: 1.5 } })).toThrow('maxPromptTokens')
    })
})
