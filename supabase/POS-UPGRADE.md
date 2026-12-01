# POS upgrade schema (November 2026)

This document describes the schema added for the card-based POS upgrade.
`supabase/schema.sql` remains the reference for everything that existed before
the upgrade (users, customers, legacy products/bills/bill items/payments,
expenses, audit logs, base RLS). Everything below is **additive**.

Authoritative DDL: every statement below is stored in the hosted project's
`supabase_migrations.schema_migrations` table. Link the project and run
`supabase db pull` if you need the exact generated SQL in a new checkout.

## Applied migrations

| Version | Name |
| --- | --- |
| 20261129161214 | `pos_upgrade_schema` |
| 20261129161240 | `pos_upgrade_rpcs` |
| 20261130080336 | `pos_bill_credit_outstanding` |
| 20261130080830 | `pos_bill_credit_outstanding_v2` |
| 20261130154449 | `harden_bill_rpc_grants` |

## New tables

All tables are owned by the signed-in business (`user_id -> auth.users.id`,
`on delete cascade`). Categories, variants, add-ons and add-on options have
`updated_at` maintained by the shared `update_updated_at_column()` trigger;
`bill_item_addons` and `bill_sequences` are append-only/increment-only and do
not need it.

```sql
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  price numeric not null check (price >= 0),
  is_default boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, name)
);

create table public.addons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  selection_type text not null default 'single'
    check (selection_type in ('single', 'multiple')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.addon_options (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  addon_id uuid not null references public.addons(id) on delete cascade,
  name text not null,
  price numeric not null default 0 check (price >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (addon_id, name)
);

-- Add-on lines are snapshotted onto the bill item so old bills never change
-- when the menu is edited later.
create table public.bill_item_addons (
  id uuid primary key default gen_random_uuid(),
  bill_item_id uuid not null references public.bill_items(id) on delete cascade,
  addon_name text not null,
  option_name text,
  price numeric not null default 0,
  quantity numeric not null default 1,
  created_at timestamptz not null default now()
);

-- One row per business. `last_number` is only ever incremented by
-- `create_bill_atomic`, which locks the row `for update`.
create table public.bill_sequences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_number bigint not null default 0,
  updated_at timestamptz not null default now()
);
```

## Columns added to existing tables

```sql
alter table public.products
  add column category_id uuid references public.categories(id) on delete set null,
  add column description text,
  add column image_url text,
  add column has_variants boolean not null default false,
  add column track_inventory boolean not null default false,
  add column sort_order integer not null default 0;

alter table public.bills
  add column bill_no bigint,             -- 1, 2, 3... printed on receipts
  add column public_token text,          -- 32-char hex for /bill.html?token=
  add column client_token text,          -- idempotency key from the device
  add column business_snapshot jsonb;    -- logo/name/address at bill time

alter table public.bill_items
  add column variant_name text,
  add column addons_total numeric not null default 0;

alter table public.business_profiles
  add column allow_walkin boolean not null default true,
  add column show_qr boolean not null default true,
  add column receipt_width text not null default '80',
  add column bill_footer text not null default 'Powered via NARIUS By Abhinash';
```

## Important constraints and indexes

```sql
-- Printed bill numbers are unique per business but optional on legacy rows.
create unique index bills_user_bill_no_key
  on public.bills (user_id, bill_no) where bill_no is not null;

create unique index bills_user_client_token_key
  on public.bills (user_id, client_token) where client_token is not null;

create unique index bills_public_token_key
  on public.bills (public_token) where public_token is not null;

create index bills_user_created_idx on public.bills (user_id, created_at desc);
create index products_user_active_idx on public.products (user_id, is_active);
create index products_user_category_idx on public.products (user_id, category_id);
create index product_variants_product_idx on public.product_variants (product_id);
create index bill_item_addons_item_idx on public.bill_item_addons (bill_item_id);
```

The two unique indexes on `client_token` and `public_token` are what make
billing safe: a retried request returns the first bill instead of creating a
second one, and a public token can only ever point to one bill.

## Row level security

RLS is enabled on all six new tables. Categories, variants, add-ons and
add-on options use the standard owner policy:

```sql
using (auth.uid() = user_id) with check (auth.uid() = user_id)
```

`bill_item_addons` is readable only when the parent bill belongs to the user;
it is written exclusively through `create_bill_atomic`. `bill_sequences` is
read-only for the owner and never written from the browser. Policies are named
`Users manage own categories`, `Users manage own variants`,
`Users manage own addons`, `Users manage own addon options`,
`Users read own bill item addons` and `Users read own bill sequence`.

## RPCs

All are `security definer` with `search_path = public` and are owned by
`postgres` so they can write across RLS-protected tables safely.

| Function | Args | Returns | Execute granted to |
| --- | --- | --- | --- |
| `create_bill_atomic` | `p_payload jsonb` | `jsonb` | `authenticated` |
| `get_public_bill` | `p_token text` | `jsonb` | `anon`, `authenticated` |
| `delete_all_business_data` | `p_confirm text` | `jsonb` | `authenticated` (owner role checked inside) |
| `narius_bill_json` | `p_bill_id uuid` | `jsonb` | nobody (internal helper) |

- `create_bill_atomic` requires an authenticated user, rejects a missing
  `client_token`, returns the existing bill when the token was already used,
  increments `bill_sequences` under `for update`, assigns the 32-char public
  token, stores the business snapshot, inserts items/add-ons/payments,
  decrements stock only when `products.track_inventory` is true, and adds any
  credit portion to `customers.outstanding_balance` and `total_purchases`.
- `get_public_bill` is the only anonymous read path. It looks up by public
  token and returns the bill, items, add-ons, payments and business snapshot.
- `delete_all_business_data` requires the exact phrase
  `DELETE ALL BUSINESS DATA` and `public.users.role = 'owner'`. It deletes
  business records only and keeps the account, profile and schema.
- `narius_bill_json` has no ownership check because it is an internal
  serializer, so its execute privilege is revoked from `public`, `anon` and
  `authenticated`; the two RPCs above call it as the owner.

## Storage

Bucket `business-assets` is public-read with owner-write policies keyed on the
first path segment (`auth.uid()`). Logo objects live at
`<user_id>/logo/<uuid>.<ext>`; product images use `<user_id>/products/...`.
Each bill stores the logo URL inside `business_snapshot`, so replacing or
removing a logo never changes a bill that was already issued.

## Seed data

The live project was seeded with 15 categories, 89 active products,
14 variants and 10 add-on groups (11 options). Seeding is idempotent on
`(user_id, name)` / `(product_id, name)` so re-running it does not duplicate
the menu.

## Restaurant POS upgrade (applied)

The production project was upgraded additively, so existing bills, items,
payments, customers, products and profile rows were preserved.

### New tables

| Table | Purpose |
| --- | --- |
| `orders` | held / saved / open orders, JSONB item snapshots, no bill number |
| `order_sequences` | per-user order numbers |
| `kots` | kitchen tickets, status, batch, print count, JSONB items |
| `kot_sequences` | per-user KOT numbers |
| `bill_audits` | old/new bill snapshot for every edit and cancellation |

### New bill columns

`order_type` (`dine_in` / `takeaway`), `table_no`, `kitchen_notes`, `order_id`,
`voided_at`, `void_reason`, `voided_by`, `refund_amount`, `edited_at`,
`edit_reason`, `edited_by`, `version`.

Voiding is a soft cancel. A cancelled bill stays in Sales History and the audit
trail, but is excluded from revenue, dashboards, analytics and payment
breakups. Deleting an order is only allowed while it is unbilled.

### New profile settings

`kot_mode` (`before_bill` / `with_bill` / `kot_only`), `cafe_menu_url`,
`receipt_printer_label`, `kot_printer_label`.

### New RPCs

| Function | Args | Execute granted to |
| --- | --- | --- |
| `save_order` | `p_payload jsonb` | `authenticated` |
| `update_order` | `p_order_id uuid, p_payload jsonb` | `authenticated` |
| `delete_order` | `p_order_id uuid` | `authenticated` |
| `create_kot` | `p_payload jsonb` | `authenticated` |
| `set_kot_status` | `p_kot_id uuid, p_status text` | `authenticated` |
| `mark_kot_printed` | `p_kot_id uuid` | `authenticated` |
| `attach_bill_order` | `p_bill_id uuid, p_order_id uuid, p_order_type text, p_table_no text, p_notes text` | `authenticated` |
| `get_bill_full` | `p_bill_id uuid` | `authenticated` (ownership checked) |
| `edit_bill_atomic` | `p_bill_id uuid, p_payload jsonb` | `authenticated` |
| `void_bill` | `p_bill_id uuid, p_reason text, p_refund numeric` | `authenticated` |

`narius_bill_json` stays an internal helper (no browser execute grant).
`get_bill_full` is the safe wrapper used by Sales History, View and Edit: it
checks `auth.uid()` owns the bill before returning the full JSON.

`delete_order` removes the unbilled order and its unbilled kitchen tickets, so
discarding a held order cannot leave an orphan KOT in the kitchen history. A
billed order is never deleted.

`save_order` and `create_kot` are idempotent on `client_token`, so a double tap
or a retry cannot duplicate an order or a kitchen ticket. `attach_bill_order`
marks the order `billed`, links every KOT of that order to the bill, and copies
the order type, table number and kitchen notes onto the bill.

`edit_bill_atomic` returns stock held by the previous item snapshot, reverses the
old customer totals, replaces items/add-ons/payments, re-applies stock and
customer totals, bumps `version`, and writes a `bill_audits` row. `void_bill`
requires a reason, restores stock, reverses customer totals, records the refund
and writes a `void` audit row.

`get_public_bill` was extended with `order_type`, `table_no`, `voided_at`,
`version`, `cafe_menu_url` and the business snapshot. It still excludes phone
numbers and internal IDs. Anonymous execute is intentional: that is the QR
bill page.

### Logo snapshot backfill

Legacy bills 1–4 had no logo in `business_snapshot`. A one-time backfill copied
the current profile logo only where the snapshot logo was empty; existing
snapshots were never overwritten. The PDF generator also normalises every logo
to PNG through a canvas, preserving aspect ratio, so WebP/JPEG/transparent logos
work on 58 mm and 80 mm paper.

### Printing

See [PRINTING-GUIDE.md](../PRINTING-GUIDE.md). Browsers cannot choose a printer
silently; the receipt and each KOT open their own print dialog, and the receipt
waits for fonts/images before printing.
