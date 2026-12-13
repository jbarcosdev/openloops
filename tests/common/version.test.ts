import { OPENLOOPS_VERSION } from '@common/constants/version'
import { version } from '../../package.json'

it('keeps the version constant equal to the one of the package', () => {
    expect(OPENLOOPS_VERSION).toBe(version)
})
