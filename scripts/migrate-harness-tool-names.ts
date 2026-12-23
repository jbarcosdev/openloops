import { MongoClient } from 'nanosaas/db'
import { getDatabaseName, secretManager } from 'nanosaas/common'
import { migrateHarnessToolNames } from '../src/db/migrations/harness-tool-names'

async function main (): Promise<void> {
    const uri = secretManager.get('OPENLOOPS_DB_URI')
    if (!uri) throw new Error('OPENLOOPS_DB_URI is required')

    const client = new MongoClient(uri)

    try {
        await client.connect()

        const report = await migrateHarnessToolNames(await client.db(getDatabaseName()), { dryRun: process.argv.includes('--dry-run') })

        console.log(JSON.stringify(report, null, 2))
    } finally {
        await client.close()
    }
}

main().catch(error => {
    console.error(error?.message ?? error)
    process.exit(1)
})
