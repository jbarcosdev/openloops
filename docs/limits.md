# Spending limits

Limits stored in the database that cap what is spent in model calls, in money and never in tokens. Use them for the plans of your product, for people, groups and organizations inside a company, or for the whole tenant.

## A limit

```typescript
import { createSpendingLimit } from 'openloops/limits/admin'
import { LimitMode, LimitTargetType, LimitWindowType } from 'openloops/limits'

await createSpendingLimit({
    actor: admin,
    payload: {
        name: 'Free, every week',
        mode: LimitMode.PERSON,
        target: { type: LimitTargetType.PLAN, id: 'free' },
        amount: 10000,
        currency: 'COP',
        window: { type: LimitWindowType.WEEK },
    },
})
```

| Field | Values |
| --- | --- |
| `mode` | `person`: each person has that amount. `shared`: everyone it covers spends from the same amount |
| `target` | for `person`: `everyone`, `plan` (`id` is your identifier of the plan), `group` (`id` and `organizationId`) or `user`. For `shared`: `everyone` (the whole tenant), `group` or `organization` |
| `amount`, `currency` | the amount in any currency. It is compared in US dollars, which is what the providers charge |
| `window` | `hours` (with `hours`, starts with the first run and a new one starts after it ends), `day`, `week`, `month` (calendar, in the time zone of the person, UTC for shared limits) or `once` (never renews, with `expiresInDays` optionally counted from the first run) |
| `enabled` | `false` leaves it without effect |

`updateSpendingLimit`, `getSpendingLimitById` (with the consumption of a shared limit), `listSpendingLimits` and `deleteSpendingLimit` are in `openloops/limits/admin`. Changing the window of a limit starts its windows again.

## Which limits apply to a person

Of the `person` limits, only the most specific level counts, with all its limits: the ones of the user, if there are none the ones of their groups (the highest amount of each window), then the ones of the plan, then the ones for everyone. A plan without limits falls to the ones for everyone. On top of them, every `shared` limit that covers the person counts. A run needs room in all of them.

## In a run

```typescript
const result = await agent.run({
    input: { message: 'hi' },
    actor,
    organizationId,
    spendingLimits: { plan: 'free' },
})

if (result.errorCode === 'USAGE_LIMIT_REACHED') result.spendingLimit
```

Without `spendingLimits` the limits are not looked at. The plan comes from your server, never from something the person can write. With a limit reached the run does not start, as with [`usageLimit`](agent.md#usage-limit). With `stopOnUsageLimit` it is also checked between the iterations of the loop. When the limits cannot be checked the run does not start and `errorCode` is `LIMIT_CHECK_FAILED`. In [automations](automations.md) return `spendingLimits` from the `run` option of the runner.

A run that starts with room finishes, so the last one can spend a little more than the limit.

## Progress bars

```typescript
import { getSpendingLimitStatuses } from 'openloops/limits'

const statuses = await getSpendingLimitStatuses({ userId, plan: 'free', organizationId })
```

One entry per limit that applies, with `limit` and `used` in the currency of the limit, `limitUsd`, `usedUsd`, `percentage`, `exhausted`, `expired` and `resetsAt`. Reading them does not start any window.

## Spend of an organization

Every model call of a run held in an organization is saved with `spendOrganizationId`. Calls made before 0.25.0 do not have it, so limits of organizations and groups count from then on.

## Exchange rates

```typescript
import { convertCurrency } from 'openloops/exchange-rates'

await convertCurrency({ from: 'COP', to: 'USD', amount: 10000 })
```

Rates come from Coinbase, then ExchangeRate-API, then CoinGecko. They are kept in the collection `exchange_rates`, one document per pair, refreshed after 12 hours and removed after 30 days without use. When every provider fails the last known rate is used. A limit in another currency cannot be saved without a rate.

## Indexes

Run `ensureIndexes` after updating: it adds the indexes of `spending_limits`, `limit_windows`, `exchange_rates` and two of `llm_calls`.
