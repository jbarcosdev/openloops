import { ActorLike, RequestContext, localeOf } from 'nanosaas/common'
import { buildUserContext } from 'nanosaas/users'
import type { Chat } from '@services/chats/entities/chat.entity'

export interface RuntimeContextParams {
    actor?: ActorLike
    requestContext?: RequestContext
    chat?: Chat
}

export function buildRuntimeContext (params: RuntimeContextParams): Record<string, any> {
    const { actor, requestContext, chat } = params

    const now = new Date()
    const profile = actor?.profile
    const context = buildUserContext(profile?.preferences, requestContext, now)
    const here = localeOf(requestContext)

    return {
        now_utc: context.now.utcNow,
        now_local: context.now.localTime,
        timezone: context.now.timezone,
        day_of_week: now.toLocaleDateString('en-US', { weekday: 'long' }),
        ...(chat?.state?.language ? { detected_language: chat.state.language } : {}),
        ...(actor ?
            {
                user_details: {
                    first_name: profile?.firstName,
                    last_name: profile?.lastName,

                    preferred_language: context.home.language,
                    residence_country_code: context.home.country,
                    residence_timezone: context.home.timezone,
                    preferred_currency_code: context.home.currency,
                }
            } : {}
        ),
        ...(requestContext ?
            {
                session_details: {
                    current_location: {
                        country_code: context.now.country,
                        currency_code: here.currency?.isoCode,
                        timezone_offset: requestContext.timezoneOffset,
                        away_from_home: context.away,
                    },
                    client_info: {
                        platform: requestContext.client.device?.os,
                        brand: requestContext.client.device?.brand,
                        model: requestContext.client.device?.model,
                    }
                }
            } : {}
        ),
    }
}
