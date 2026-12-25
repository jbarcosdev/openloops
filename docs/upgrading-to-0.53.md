# Upgrading to 0.53

A quota is now a list of limits that can cap spending and files. If you do not use quotas, update the package and you are done.

## Migrate the saved quotas

```typescript
import { ensureIndexes, migrateQuotas } from 'openloops/db'

await migrateQuotas(db, { dryRun: true })
await migrateQuotas(db)
await ensureIndexes(db)
```

It copies the quotas of `spending_quotas` into `quotas`, which the package reads from now on, and does not touch the old collection. Run it once per database, right after deploying: until then no quota applies.

- Quotas of the same people become one with all their limits, named as the oldest. Of two limits for the same window the lowest stays, which is the one that was ruling.
- The ones that were off are left out of the merge unless all of them were.
- The windows that had started keep their start.

## Change your code

| Before | Now |
| --- | --- |
| `agent.run({ spendingQuotas })` | `agent.run({ quotas })` |
| `result.spendingQuota` | `result.quota` |
| `createSpendingQuota({ payload: { amount, currency, window } })` | `createQuota({ payload: { limits: [{ resource: 'spending', amount, currency, window }] } })` |
| `getSpendingQuotaStatuses` | `getQuotaStatuses` |
| `checkSpendingQuotas` | `checkQuotas({ resource: QuotaResource.SPENDING })` |
| `SpendingQuotaError` | `QuotaError` |
| `status.limitUsd`, `status.usedUsd` | `status.limit` and `status.used`, in `status.currency` |
