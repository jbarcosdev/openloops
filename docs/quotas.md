# Quotas

Quotas stored in the database that cap what a person or a group of people uses: money spent in model calls (never tokens) and space taken by files. Use them for the plans of your product, for people, groups and organizations inside a company, or for the whole tenant.

## A quota

```typescript
import { createQuota } from 'openloops/quotas/admin'
import { QuotaMode, QuotaResource, QuotaTargetType, QuotaWindowType } from 'openloops/quotas'

await createQuota({
    actor: admin,
    payload: {
        name: 'Free plan',
        mode: QuotaMode.PERSON,
        target: { type: QuotaTargetType.PLAN, id: 'free' },
        limits: [
            { resource: QuotaResource.SPENDING, amount: 3000, currency: 'COP', window: { type: QuotaWindowType.HOURS, hours: 5 } },
            { resource: QuotaResource.SPENDING, amount: 10000, currency: 'COP', window: { type: QuotaWindowType.WEEK } },
            { resource: QuotaResource.STORAGE, amount: 500_000_000 },
        ],
    },
})
```

| Field | Values |
| --- | --- |
| `mode` | `person`: each person has that much. `shared`: everyone it covers uses up the same amount |
| `target` | for `person`: `everyone`, `plan` (`id` is your identifier of the plan), `group` (`id` and `organizationId`) or `user`. For `shared`: `everyone` (the whole tenant), `group` or `organization` |
| `limits` | 1 to 10, one per resource and window. All of them must have room |
| `enabled` | `false` leaves it without effect |

Every limit has a `resource` and an `amount`, where 0 allows nothing. What else it has depends on the resource:

| `resource` | `amount` | `currency` | `window` |
| --- | --- | --- | --- |
| `spending` | money spent in model calls, never tokens | any, compared in US dollars, which is what the providers charge | yes |
| `storage` | bytes kept in files | no | no: deleting a file or letting it expire frees its space |

A `window` is `hours` (with `hours`, starts with the first run and a new one starts after it ends), `day`, `week`, `month` (calendar, in the time zone of the person, UTC for shared quotas) or `once` (never renews, with `expiresInDays` optionally counted from the first run).

There is one quota per mode and target: creating a second one answers 409. The index that enforces it is created by `ensureIndexes`.

`updateQuota` (what is not sent stays, and `limits` is replaced as a whole), `getQuotaById` (with the consumption of a shared quota in `statuses`), `listQuotas` and `deleteQuota` are in `openloops/quotas/admin`. A limit whose window changes starts it again, and the others keep theirs.

## Which quotas apply to a person

Each resource is resolved on its own. Of the `person` quotas that limit it, only the most specific level counts: the one of the user, if there is none the ones of their groups (the highest amount of each window), then the one of the plan, then the one for everyone. On top of them, every `shared` quota that covers the person counts.

So with a quota for everyone with spending and storage, and one for the plan `pro` with only spending, a `pro` person has the spending of their plan and the storage of everyone.

## In a run

```typescript
const result = await agent.run({
    input: { message: 'hi' },
    actor,
    organizationId,
    quotas: { plan: 'free' },
})

if (result.errorCode === 'SPENDING_QUOTA_REACHED') result.quota
```

Without `quotas` the quotas are not looked at. The plan comes from your server, never from something the person can write. With a quota reached the run does not start, as with [`usageLimit`](agent.md#usage-limit). It is also checked before each later iteration of the loop, so a long task stops when a quota is reached in the middle of it and the chat is marked as `failed` with `SPENDING_QUOTA_REACHED`. That costs the queries of the check on every iteration: create the agent with `stopOnUsageLimit: false` to check only before the run. When the quotas cannot be checked the run does not start and `errorCode` is `QUOTA_CHECK_FAILED`. In [automations](automations.md) return `quotas` from the `run` option of the runner.

A run can spend a little more than the quota: with the check between iterations, the cost of the call that went over it, and without it, whatever the run spends after it started with room.

## Progress bars

```typescript
import { getQuotaStatuses } from 'openloops/quotas'

const statuses = await getQuotaStatuses({ userId, plan: 'free', organizationId })
```

One entry per limit that applies, with `resource`, `window`, `currency`, `limit` and `used` (in the unit of the limit), `percentage`, `exhausted`, `expired` and `resetsAt`. With `resource` it gives only those. Reading them does not start any window.

## Storage

In a run with `quotas`, an attachment that does not fit is not saved and the model is told. When your own server receives the files, pass `quotas` to `uploadFile` or `createFileUpload`, which throw a `QuotaError` (402, `STORAGE_QUOTA_REACHED`), or ask first:

```typescript
import { checkQuotas, QuotaResource } from 'openloops/quotas'

await checkQuotas({ resource: QuotaResource.STORAGE, userId, plan: 'free', organizationId, needed: size })
```

With `needed: 0` it only tells whether files are allowed. Files that were deleted or have expired do not count, and uploads announced but not completed do. Two uploads at the same moment can go over the limit by one of them.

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
