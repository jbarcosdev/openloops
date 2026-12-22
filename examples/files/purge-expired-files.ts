import { purgeExpiredFiles } from 'openloops/files'
import { S3FileStorage } from 'openloops/files/s3'
import { Logger } from 'nanosaas/common'

/**
 * Removes the files whose retention ended and the uploads that were never completed.
 * Nobody calls it by itself: run it on a schedule that you own, such as an EventBridge rule that invokes this handler, or a cron.
 * It needs no user. Each pass handles up to 500 files by default, so a rule that runs every hour keeps up.
 */
const files = { storage: new S3FileStorage({ bucket: process.env.FILES_BUCKET!, region: process.env.AWS_REGION }) }

export async function handler () {
    const logger = new Logger()

    const { purged, failed } = await purgeExpiredFiles({ files })

    logger.info({ purged, failed }, '[Demo] Files purged')

    return { purged, failed }
}
