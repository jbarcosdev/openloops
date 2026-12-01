import { toolNamespace, uniqueToolNamespace } from '@harness/utils/tool-namespace'

describe('toolNamespace', () => {
    it('turns a name into lowercase snake case', () => {
        expect(toolNamespace('Slack ROI')).toBe('slack_roi')
        expect(toolNamespace('Slack_ROI')).toBe('slack_roi')
        expect(toolNamespace('zainar-dev')).toBe('zainar_dev')
    })

    it('drops accents and collapses separators so the prefix never holds a double underscore', () => {
        expect(toolNamespace('  Café  Ñandú!! ')).toBe('cafe_nandu')
        expect(toolNamespace('a__b -- c')).toBe('a_b_c')
        expect(toolNamespace('__x__')).toBe('x')
    })

    it('keeps it short enough to leave room for the name of the tool', () => {
        const namespace = toolNamespace('An extremely long name of a tool server that nobody should write')

        expect(namespace.length).toBeLessThanOrEqual(24)
        expect(namespace).toMatch(/^[a-z0-9_]+$/)
        expect(namespace.endsWith('_')).toBe(false)
    })

    it('gives a stable name to names without any latin letter', () => {
        expect(toolNamespace('飞书')).toMatch(/^server_[0-9a-f]{6}$/)
        expect(toolNamespace('🚀🔥')).toMatch(/^server_[0-9a-f]{6}$/)
        expect(toolNamespace('飞书')).toBe(toolNamespace('飞书'))
        expect(toolNamespace('飞书')).not.toBe(toolNamespace('钉钉'))
    })
})

describe('uniqueToolNamespace', () => {
    it('keeps a free namespace and numbers a taken one', () => {
        const taken = new Set(['slack_roi'])

        expect(uniqueToolNamespace('other', taken)).toBe('other')
        expect(uniqueToolNamespace('slack_roi', taken)).toBe('slack_roi_2')
        expect(uniqueToolNamespace('slack_roi', new Set(['slack_roi', 'slack_roi_2']))).toBe('slack_roi_3')
    })

    it('stays inside the limit when it has to number a long name', () => {
        const long = 'a'.repeat(24)

        expect(uniqueToolNamespace(long, new Set([long])).length).toBeLessThanOrEqual(24)
    })
})
