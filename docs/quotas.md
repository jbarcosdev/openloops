# Spending quotas

Quotas stored in the database that cap what is spent in model calls, in money and never in tokens. Use them for the plans of your product, for people, groups and organizations inside a company, or for the whole tenant.

## A quota

```typescript
import { createSpendingQuota } from 'openloops/quotas/admin'
import { QuotaMode, QuotaTargetType, QuotaWindowType } from 'openloops/quotas'

await createSpendingQuota({
    actor: admin,
    payload: {
        name: 'Free, every week',
        mode: QuotaMode.PERSON,
        target: { type: QuotaTargetType.PLAN, id: 'free' },
        amount: 10000,
        currency: 'COP',
        window: { type: QuotaWindowType.WEEK },
    },
})
```

| Field | Values |
| --- | --- |
| `mode` | `person`: each person has that amount. `shared`: everyone it covers spends from the same amount |
| `target` | for `person`: `everyone`, `plan` (`id` is your identifier of the plan), `group` (`id` and `organizationId`) or `user`. For `shared`: `everyone` (the whole tenant), `group` or `organization` |
| `amount`, `currency` | the amount in any currency. It is compared in US dollars, which is what the providers charge |
| `window` | `hours` (with `hours`, starts with the first run and a new one starts after it ends), `day`, `week`, `month` (calendar, in the time zone of the person, UTC for shared quotas) or `once` (never renews, with `expiresInDays` optionally counted from the first run) |
| `enabled` | `false` leaves it without effect |

`updateSpendingQuota`, `getSpendingQuotaById` (with the consumption of a shared quota), `listSpendingQuotas` and `deleteSpendingQuota` are in `openloops/quotas/admin`. Changing the window of a quota starts its windows again.

## Which quotas apply to a person

Of the `person` quotas, only the most specific level counts, with all its quotas: the ones of the user, if there are none the ones of their groups (the highest amount of each window), then the ones of the plan, then the ones for everyone. A plan without quotas falls to the ones for everyone. On top of them, every `shared` quota that covers the person counts. A run needs room in all of them.

## In a run

```typescript
const result = await agent.run({
    input: { message: 'hi' },
    actor,
    organizationId,
    spendingQuotas: { plan: 'free' },
})

if (result.errorCode === 'SPENDING_QUOTA_REACHED') result.spendingQuota
```

Without `spendingQuotas` the quotas are not looked at. The plan comes from your server, never from something the person can write. With a quota reached the run does not start, as with [`usageLimit`](agent.md#usage-limit). It is also checked before each later iteration of the loop, so a long task stops when a quota is reached in the middle of it and the chat is marked as `failed` with `SPENDING_QUOTA_REACHED`. That costs the queries of the check on every iteration: create the agent with `stopOnUsageLimit: false` to check only before the run. When the quotas cannot be checked the run does not start and `errorCode` is `QUOTA_CHECK_FAILED`. In [automations](automations.md) return `spendingQuotas` from the `run` option of the runner.

A run can spend a little more than the quota: with the check between iterations, the cost of the call that went over it, and without it, whatever the run spends after it started with room.

## Progress bars

```typescript
import { getSpendingQuotaStatuses } from 'openloops/quotas'

const statuses = await getSpendingQuotaStatuses({ userId, plan: 'free', organizationId })
```

One entry per quota that applies, with `quota` and `used` in the currency of the quota, `limitUsd`, `usedUsd`, `percentage`, `exhausted`, `expired` and `resetsAt`. Reading them does not start any window.

## Spend of an organization

Every model call of a run held in an organization is saved with `spendOrganizationId`. Calls made before 0.25.0 do not have it, so quotas of organizations and groups count from then on.

## Exchange rates

```typescript
import { convertCurrency } from 'openloops/exchange-rates'

await convertCurrency({ from: 'COP', to: 'USD', amount: 10000 })
```

Rates come from Coinbase, then ExchangeRate-API, then CoinGecko. They are kept in the collection `exchange_rates`, one document per pair, refreshed after 12 hours and removed after 30 days without use. When every provider fails the last known rate is used. A quota in another currency cannot be saved without a rate.

## Indexes

Run `ensureIndexes` after updating: it adds the indexes of `spending_quotas`, `quota_windows`, `exchange_rates` and two of `llm_calls`.
