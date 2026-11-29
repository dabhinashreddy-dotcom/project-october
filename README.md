# NARIUS By Abhinash — Billing & POS

A fast, offline-tolerant billing and point-of-sale app for a single shop, built as a
static site on **Supabase** (Postgres + Auth) and deployable to **Netlify**.

Live: <https://nariusbyabhinash.netlify.app/>

## Features

- **Billing / POS** — product search by name, SKU or barcode, per-line quantity and
  discount, GST per product, cash / UPI / card / credit / split payments.
- **Customers** — purchase totals, outstanding credit, per-customer bill history.
- **Products & inventory** — catalogue, stock levels, minimum-stock alerts, stock
  adjustments, soft-delete (deactivate) so old bills stay intact.
- **Expenses & analytics** — monthly expenses, sales totals, average bill, top
  products, monthly trend.
- **Invoices** — 80 mm PDF receipt via jsPDF and a WhatsApp share link.
- **Offline mode** — bills created offline are queued in IndexedDB and replayed when
  the connection returns.
- **Backup** — one-click JSON export of all business data.
- **Dark / light theme**, responsive down to phone widths, installable PWA.

## Stack

| Layer | Choice |
|---|---|
| UI | Plain HTML + CSS + vanilla JS (no build step) |
| Data / auth | Supabase (`@supabase/supabase-js` v2) |
| PDF | jsPDF 2.5.1 (CDN) |
| Hosting | Netlify static publish |

## Project layout

```
index.html                 login page (Admin ID + password, show/hide toggle)
dashboard.html             overview + recent sales
billing.html               POS / new bill
sales.html                 bill history, PDF + WhatsApp per bill
customers.html             customer list + add form
customer-details.html      one customer's bills
products.html              product catalogue + editor
inventory.html             stock levels + adjustments
expenses.html              expense tracker
analytics.html             sales / product / monthly reports
backup.html                JSON export + offline queue
settings.html              theme, currency, tax, password change
business-profile.html      invoice header details
invoice-customization.html receipt preview

css/style.css              full light/dark responsive stylesheet
js/supabase-client.js      Supabase client (publishable key only)
js/login.js                auth guard, login, password toggle, theme
js/db.js                   data layer, RLS queries, offline queue
js/billing.js              POS logic
js/dashboard.js            dashboard widgets
js/pages.js                controllers for the remaining pages
js/pdf-generator.js        jsPDF receipt
js/whatsapp.js             WhatsApp share
sw.js                      service worker (network-first)
supabase/schema.sql        reference schema + RLS policies
supabase/AUTH-SETUP.md     admin creation / rotation
```

## Authentication model

Supabase Auth (email + password) is the only source of truth. The login screen shows
a plain **Admin ID**; the browser maps it to an internal address:

```
Admin ID  abhinash   →   abhinash@narius.local
```

- Passwords are hashed and verified by Supabase Auth. **No password ever exists in
  this repo, in HTML, or in JavaScript.**
- Sessions are persisted by supabase-js and refreshed automatically.
- Every protected page calls `initProtectedPage()`, which redirects to `index.html`
  when there is no valid session.
- Sign-out clears the session locally and on the server.

To create or reset the admin, see [`supabase/AUTH-SETUP.md`](supabase/AUTH-SETUP.md).

## Security

- **Row Level Security is enabled on every table.** Each policy keys off `auth.uid()`,
  so an account can only read and write its own rows.
- The browser ships **only the publishable key** (`sb_publishable_…`). That key is
  safe to expose *because* RLS is on.
- **Never** put `sb_secret_…` or a `service_role` JWT in this repo, in
  `js/supabase-client.js`, or anywhere Netlify serves. Those bypass RLS.
- `.gitignore` excludes `.env*`, `backups/`, database dumps and keys.
- The legacy `users.password_hash` column is unused and defaults to `!`, which can
  never match a bcrypt hash.

## Local development

No build step. Serve the folder over HTTP (the service worker and ES modules need
an origin):

```bash
npx serve .
# or
python -m http.server 8000
```

Then open <http://localhost:8000/> and sign in with the admin ID and password.

> Opening `index.html` directly via `file://` will break the service worker and
> Supabase redirects. Use a local server.

## Database

The live schema is documented in [`supabase/schema.sql`](supabase/schema.sql). It is
safe to re-run: tables use `if not exists`, policies are dropped and recreated, and
triggers are recreated. It does **not** create the admin account — do that first
(see `AUTH-SETUP.md`), then insert the matching `public.users` row.

Key invariants:

- `users.id` references `auth.users(id)` on delete cascade.
- `business_profiles.user_id` is unique (one profile per account).
- `bills` is unique on `(user_id, bill_number)`.
- `bill_items` and `payments` inherit access through their parent bill.

## Deploying

Netlify is configured by `netlify.toml` (publish `.`, no build command). Pushing to
`main` triggers a deploy if the site is linked to the repository. Otherwise:

```bash
netlify deploy --prod --dir .
```

After deploying, hard-reload once so the new service worker (`narius-v3`) replaces
any cached copy.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "Invalid login credentials" | Wrong ID/password. The ID is the part before `@narius.local`. |
| Login page reloads with `?username=…` | A stale cached `login.js`; hard-reload or clear site data. |
| Stuck on the login screen after signing in | Session storage blocked (private mode); allow site data. |
| Data missing after sign-in | You are signed in as a different account; each account sees only its own rows. |
| PDF has no ₹ symbol | jsPDF's built-in fonts lack the glyph; receipts print `Rs.` instead. |

## License

Private / proprietary — NARIUS By Abhinash.
