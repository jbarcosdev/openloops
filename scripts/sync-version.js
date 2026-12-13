const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { version } = require('../package.json')

writeFileSync(join(__dirname, '../src/common/constants/version.ts'), `export const OPENLOOPS_VERSION = '${version}'\n`)
