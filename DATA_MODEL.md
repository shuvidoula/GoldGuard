# Data Model

All persisted financial data is stored in IndexedDB. UI preferences only are
stored in `localStorage`.

## Core Rules

- Every entity has `id`, `createdAt`, and `updatedAt`.
- Workspace-scoped entities include `workspaceId`.
- IDs are generated with `crypto.randomUUID()` when available.
- Dates are stored as ISO strings and displayed through the active locale.
- Money is stored as `{ minor: integer, currency: "USD" }`.
- Expense, income, transfer, and savings form inputs reject `NaN`, `Infinity`,
  unsafe integers, and negative expense amounts.
- Balances are calculated from immutable opening balances plus transactions and
  savings movements; account balances are not edited directly.

## Stores

- `meta`: schema metadata.
- `workspaces`: personal and family budget spaces.
- `familyMembers`: local family participants for the family workspace.
- `accounts`: cash/electronic money containers.
- `categories`: system and custom categories. System categories use stable keys.
- `transactions`: expense, income, transfer, savings, withdrawal, adjustment.
- `attachments`: receipt/avatar blobs and thumbnails.
- `savingsGoals`: savings targets.
- `savingsMovements`: contribution and withdrawal history.
- `recurringPayments`: subscriptions, rent, utilities, loans, taxes, and other rules.
- `paymentHistory`: paid/skipped occurrences for recurring payments.
- `exchangeRates`: manual rates against the workspace base currency.

## Balance Calculation

Account balance:

1. Start with `account.openingBalance.minor`.
2. Add income transactions for the account.
3. Subtract expense transactions for the account.
4. Add signed adjustment transactions for the account.
5. For transfers, subtract from the source account and add to the target account.
6. For savings contributions, subtract from the account.
7. For savings withdrawals, add back to the account.

Savings balance:

1. Sum `savingsMovements` by goal and currency.
2. Contributions increase the goal balance.
3. Withdrawals reduce the goal balance.

Available funds are account balances only. Savings are goal balances only.
Total assets are available funds plus savings. Contributions to goals reduce
available funds and increase savings, so they do not change total assets.

## Multi-Currency Totals

Amounts with the same currency can be added directly. Amounts with different
currencies are never added unless a manual exchange rate exists for each
non-base currency. When a rate is missing, the UI shows separate currency
totals and lists missing rates. Converted totals are labeled as manual-rate
figures and keep the rate update date.

## Recurring Payments

Marking a recurring payment as paid:

1. Builds a stable occurrence key from payment ID and due date.
2. Checks `paymentHistory` for that key to prevent duplicate payments.
3. Creates one normal expense transaction linked to the recurring payment.
4. Saves a payment history row.
5. Advances `nextDate` with clamped calendar math for 28/29/30/31 day cases.

Skipping an occurrence writes payment history without creating a transaction.
