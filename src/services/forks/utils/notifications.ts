import { Scope } from 'nanosaas/db'
import { NotificationChannel, notificationTypes, sendNotification } from 'nanosaas/notifications'

export enum ForkNotificationType {
    ATTENTION = 'openloops_attention',
    FINISHED = 'openloops_forks_finished',
}

export interface ForkNotification {
    type: ForkNotificationType
    userId: string
    parentChatId: string
    title: string
    body?: string
}

/** Registers the types only when the consumer did not, so a definition with other channels or a different `mandatory` is respected. Attention is mandatory because the work is stopped until the person answers. */
export function registerForkNotificationTypes (): void {
    if (!notificationTypes.has(ForkNotificationType.ATTENTION)) notificationTypes.register({ type: ForkNotificationType.ATTENTION, channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL, NotificationChannel.PUSH], mandatory: true })
    if (!notificationTypes.has(ForkNotificationType.FINISHED)) notificationTypes.register({ type: ForkNotificationType.FINISHED, channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH] })
}

export async function sendForkNotification (notification: ForkNotification): Promise<void> {
    await sendNotification({
        scope: Scope.system('Tell the owner of a conversation that its forks need an answer or finished'),
        payload: {
            userId: notification.userId,
            type: notification.type,
            title: notification.title,
            body: notification.body,
            data: { chatId: notification.parentChatId },
        },
    })
}
