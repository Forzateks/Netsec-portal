# Disaster Recovery Runbook

> **New here, or non-technical?** Read the plain-English overview first:
> [`recovery-guide-simple.md`](recovery-guide-simple.md). It explains what can go wrong,
> the two safety nets (GitHub for the app, backups for the data), and when to use this
> runbook. *This* file is the detailed click-by-click steps for the data restore.
> For a one-page crisis reference, print [`EMERGENCY-CARD.md`](EMERGENCY-CARD.md).

**Purpose:** restore the NetSec Portal database from a Full Backup .zip after total Supabase project loss (project deleted, region outage, account compromise, etc.).

**Audience:** Mohammed Nasif / Venkatesan / whoever has the GitHub repo + Supabase billing access.

**Prerequisites:**

- Access to the GitHub repo (`Forzateks/Netsec-portal`).
- A Supabase account that can create a new project.
- A recent **Full Backup** .zip — generated from **Admin Tools → Reports & Backup → Full Backup (Excel + SQL .zip)**.
- The schema. See _Step 2_ below — if the live project is still reachable, dump it now and check in `docs/schema.sql`; otherwise you'll rebuild schema from migration history (slower).

---

## What's in the backup .zip

Every Full Backup contains three files:

| File | Purpose |
|---|---|
| `netsec-backup-<DATE>.xlsx` | Every table as a separate sheet. Human-readable. Use this to eyeball data before restoring, or to extract a single row/value when the DB is intact. |
| `netsec-backup-<DATE>.sql` | Data-only INSERT statements for all 30 tables, in FK-safe order, wrapped in `BEGIN`/`COMMIT`. **This is what you apply during recovery.** |
| `README.txt` | One-page summary: when it was generated, table count, row count, pointer to this runbook. |

The backup is **data-only**. The schema (CREATE TABLE statements, RLS policies, functions, triggers) is **not** in the .zip — see Step 2.

---

## Tables covered by the backup

30 tables, in restore order (parents before children):

1. `user_profiles`
2. `customers`
3. `vendors`
4. `product_lines`
5. `engagements`
6. `engagement_milestones`
7. `amc_contracts`
8. `amc_contract_engagements`
9. `amc_contract_activity_log`
10. `ps_deals`
11. `ps_milestones`
12. `ps_deal_activity_log`
13. `unified_sessions`
14. `ot_sessions`
15. `annual_leave`
16. `leave_requests`
17. `comp_off_register`
18. `comp_off_requests`
19. `inventory`
20. `inventory_activity_log`
21. `certificates`
22. `employee_skills`
23. `kb_articles`
24. `notifications`
25. `dashboard_alert_snoozes`
26. `team_members`
27. `tasks`
28. `task_assignments`
29. `task_templates`
30. `task_template_assignees`
31. `public_holidays` (v193 — standalone, no foreign keys)
32. `inventory_models` (v199 — standalone, no foreign keys)
33. `learning_entries` (v201 — after `product_lines`; references it with ON DELETE SET NULL)
34. `lab_devices` (v217 — standalone)
35. `lab_flows` (v221 — standalone)

(`backup_log` is intentionally excluded — it's the backup audit trail, not user data.)

`auth.users` is **not** in the backup — it's owned by Supabase Auth. See Step 6 for re-creating users.

---

## Restoration procedure

### Step 1 — Take a fresh backup of the live project (if reachable)

If the existing project is still up at all, take ONE MORE Full Backup before doing anything else. The most recent data wins; an hour-stale backup beats a week-stale one.

- Log in as the manager → Admin Tools → **Full Backup (Excel + SQL .zip)**
- Verify the .zip downloaded and the README's row count looks reasonable.

If the project is already gone, skip to Step 2 with the most recent available backup.

### Step 2 — Get `schema.sql`

> ⚠️ **This is the #1 thing that makes a restore fail.** The data dump (`.zip`) only works
> if it's loaded into a database with the **matching structure**. That structure comes from
> `docs/schema.sql`. If that file is **out of date** (someone added a table/column and didn't
> refresh it), the data import will throw errors — you'll be debugging mismatches in the
> middle of an incident. **Keep it current** and you avoid the worst of recovery pain.
>
> **How to know it's current:** the last commit that changed `docs/schema.sql` should be on
> or after the last database migration. If a migration shipped without a matching schema.sql
> update, it's stale — regenerate it (below) before relying on it.

The schema lives outside the data backup .zip. It's checked into the repo at **`docs/schema.sql`**. That file is the canonical schema — apply it to the new project's SQL Editor in Step 4.

**Keep `docs/schema.sql` fresh.** Any time the live database gets a schema change (new table, new column, new RLS policy, new trigger), regenerate it. Two ways:

- **Via Supabase CLI:** `supabase db dump --schema-only --project-ref rxxcrlobbtlvjgcqgjjm > docs/schema.sql`
- **Via catalog queries:** repeat the queries used to build the v89 file (see git history of `docs/schema.sql` for the queries). The Supabase MCP tools (`execute_sql` against `information_schema` and `pg_catalog`) work too.

After regenerating, diff against the previous version — the diff should match the migrations applied since.

**If `docs/schema.sql` is stale or missing entirely** (you forgot to refresh after a migration): the slow fallback is to replay every migration in order. The migration list is at Supabase Studio → Database → Migrations. This is genuinely painful — don't let the file get stale.

### Step 3 — Provision a new (empty) Supabase project

- Go to https://supabase.com/dashboard → New Project
- Region: same as the original (or as close as possible) to keep latency consistent.
- DB password: generate a strong one and stash it in your password manager.
- Wait ~2 minutes for provisioning.

Note the new project's:
- Project URL (looks like `https://abcdefgh.supabase.co`)
- `anon` public key (Settings → API)
- `service_role` secret key (Settings → API — do NOT commit this anywhere)

### Step 4 — Apply schema.sql

In the new project's **SQL Editor**:

1. Paste the contents of `schema.sql`.
2. Run it.
3. Confirm no errors. (Some `CREATE EXTENSION` lines may say "already exists" — that's fine, Supabase ships them by default.)

Verify the table count:
```sql
SELECT COUNT(*) FROM information_schema.tables
WHERE table_schema='public' AND table_type='BASE TABLE';
```
Expect ~30: the 28 user-data tables restored here, plus `backup_log` (audit trail)
and any leftover temp tables (e.g. `_cleanup_v109_backup`). Don't chase an exact
number — confirm the 28 backup tables from the list above all exist and the count
matches whatever `docs/schema.sql` defines.

### Step 5 — Apply the data dump

In the same SQL Editor, paste the contents of `netsec-backup-<DATE>.sql` from inside the .zip. Run it.

The dump:
- Wraps everything in `BEGIN` / `COMMIT` — if any statement fails, nothing is committed.
- Uses `OVERRIDING SYSTEM VALUE` on identity columns so original ids are preserved (FK references depend on this).
- Bumps each table's identity sequence past `max(id)` after the inserts so the next app insert won't collide.

**Run as the project owner.** The SQL Editor uses the `service_role` by default in the dashboard — that's correct. The `anon` and `authenticated` roles will be blocked by RLS.

**If the file is large (>1MB):** Supabase Studio's SQL editor may struggle. Alternative — use `psql` from a local terminal:
```bash
psql 'postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres' -f netsec-backup-<DATE>.sql
```
Connection string is under **Settings → Database → Connection String**.

### Step 5b — Restore the certificate files (Storage)

The data dump restored the `certificates` **table** (the records), but the actual PDF/image
files live in Supabase **Storage**, which is **not** in the `.zip`. As of this writing that's
the **`certificates`** bucket — **~37 files, ~16 MB, private**. Each `certificates` row's
`file_url` is a path like `<employee-slug>/<timestamp>_<filename>` inside that bucket.

You need a **separate, recent export of the bucket** (see "Backing up the certificate files"
in [`recovery-guide-simple.md`](recovery-guide-simple.md) §3 — keep one alongside each `.zip`).

To restore:

1. In the new project: **Storage → New bucket** → name it exactly **`certificates`** → set it
   **Private** (not public) → create.
2. Upload your saved files back into it, preserving the **same folder paths** as the originals
   (so each row's `file_url` resolves). The dashboard uploader keeps folder structure if you
   drag whole folders; for many files, the Supabase CLI (`supabase storage cp --recursive`) or
   a small script is faster.
3. Spot-check: in the app, open **Certificates** and preview one — the PDF should load.

**If you don't have the files** (no Storage export was kept): the records still exist, but
previews/downloads will fail. Either re-collect the PDFs from employees and re-upload, or
accept the dangling links. This is exactly why §6's checklist says to back up Storage too.

### Step 6 — Re-invite users via Supabase Auth

`auth.users` is not in the backup. After Step 5, the data is restored but no one can log in yet — the email→user_id mappings are gone.

In the new project's **Authentication → Users → Invite**:

Send invites to each row in `user_profiles`:
- venkat@gulfitd.com
- adil@gulfitd.com
- darayus@gulfitd.com
- nasif@gulfitd.com
- ahmed@gulfitd.com
- prasanth@gulfitd.com
- salman@gulfitd.com
- afsal@gulfitd.com

Each user receives the invite email, sets a password, and on first login the existing `user_profiles` row (matched by email via the `current_employee_name()` RLS helper) takes effect. No need to update `user_profiles.user_id` — the helper functions key off `auth.jwt()->>'email'`, not the UUID.

Confirm RLS works: log in as one of the employees → confirm they only see their own OT/leave/etc.

### Step 7 — Verify row counts

Run this query in the new project's SQL Editor and compare against the README.txt row count from the backup:

```sql
SELECT 'user_profiles' AS t, COUNT(*) FROM user_profiles
UNION ALL SELECT 'customers',               COUNT(*) FROM customers
UNION ALL SELECT 'vendors',                 COUNT(*) FROM vendors
UNION ALL SELECT 'product_lines',           COUNT(*) FROM product_lines
UNION ALL SELECT 'engagements',             COUNT(*) FROM engagements
UNION ALL SELECT 'engagement_milestones',   COUNT(*) FROM engagement_milestones
UNION ALL SELECT 'amc_contracts',           COUNT(*) FROM amc_contracts
UNION ALL SELECT 'amc_contract_engagements',COUNT(*) FROM amc_contract_engagements
UNION ALL SELECT 'amc_contract_activity_log',COUNT(*) FROM amc_contract_activity_log
UNION ALL SELECT 'ps_deals',                COUNT(*) FROM ps_deals
UNION ALL SELECT 'ps_milestones',           COUNT(*) FROM ps_milestones
UNION ALL SELECT 'ps_deal_activity_log',    COUNT(*) FROM ps_deal_activity_log
UNION ALL SELECT 'unified_sessions',        COUNT(*) FROM unified_sessions
UNION ALL SELECT 'ot_sessions',             COUNT(*) FROM ot_sessions
UNION ALL SELECT 'annual_leave',            COUNT(*) FROM annual_leave
UNION ALL SELECT 'leave_requests',          COUNT(*) FROM leave_requests
UNION ALL SELECT 'comp_off_register',       COUNT(*) FROM comp_off_register
UNION ALL SELECT 'comp_off_requests',       COUNT(*) FROM comp_off_requests
UNION ALL SELECT 'inventory',               COUNT(*) FROM inventory
UNION ALL SELECT 'inventory_activity_log',  COUNT(*) FROM inventory_activity_log
UNION ALL SELECT 'certificates',            COUNT(*) FROM certificates
UNION ALL SELECT 'employee_skills',         COUNT(*) FROM employee_skills
UNION ALL SELECT 'kb_articles',             COUNT(*) FROM kb_articles
UNION ALL SELECT 'notifications',           COUNT(*) FROM notifications
UNION ALL SELECT 'dashboard_alert_snoozes', COUNT(*) FROM dashboard_alert_snoozes
UNION ALL SELECT 'team_members',            COUNT(*) FROM team_members
UNION ALL SELECT 'tasks',                   COUNT(*) FROM tasks
UNION ALL SELECT 'task_assignments',        COUNT(*) FROM task_assignments
UNION ALL SELECT 'task_templates',          COUNT(*) FROM task_templates
UNION ALL SELECT 'task_template_assignees', COUNT(*) FROM task_template_assignees;
```

Counts must match the source exactly. If any row count is off, the dump likely hit an FK error — re-check the `BEGIN`/`COMMIT` log in the SQL Editor.

### Step 8 — Point the app at the new project

Edit the Supabase URL and anon key in the app:

- In **`js/core/state.js`** (top of file — the `SUPABASE_URL` and `SUPABASE_KEY` constants
  fed to `supabase.createClient(...)`), update:
  - `SUPABASE_URL` (`https://rxxcrlobbtlvjgcqgjjm.supabase.co`) → the new project URL
  - `SUPABASE_KEY` → the new project's anon key (Settings → API → `anon` public)
- Commit + push to `master`.
- Cloudflare Pages auto-deploys in ~30s.

Hard-refresh the live site. Log in. Spot-check a few flows:
- Dashboard renders without errors
- OT Sessions list populated
- Engagement Summary populated
- Team Portfolio loads

### Step 8b — If the Cloudflare site itself is gone

Step 8 assumes Cloudflare Pages is still serving the app and just needs the new push. If the
**Pages project was deleted** or you're rebuilding hosting from scratch, re-create it — the
code is intact in GitHub, so this is quick:

1. **Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git.**
2. Authorise GitHub and pick the **`Forzateks/Netsec-portal`** repository.
3. Production branch: **`master`**.
4. Build settings (this is a plain static site — **no build step**):
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/` (the repository root — `index.html` is at the top level)
   - **Root directory:** *(leave default / empty)*
5. No environment variables are needed (the Supabase URL + anon key live in the committed
   code, in `js/core/state.js`).
6. **Save and Deploy.** You'll get a new `*.pages.dev` URL. Cloudflare re-deploys automatically
   on every future push to `master`.

> The previous public URL was `netsec-portal.pages.dev`. A new Pages project gets a new
> subdomain unless you re-attach the same custom domain. Update any bookmarks/links if the
> URL changes.

### Step 9 — Re-test the backup pipeline

Once restored, take a fresh Full Backup from the new project. Confirm:
- The .zip downloads
- Row counts in the new backup match Step 7

You now have a verified-working recovery and a known-good backup of the recovered state.

---

## Test-the-runbook drill (do this once a quarter)

The most expensive part of disaster recovery is the first time you do it. Eliminate that cost by doing a dry run on a throwaway Supabase project once a quarter:

1. Take a Full Backup of the live project.
2. Spin up a new free-tier Supabase project ("netsec-dr-drill-YYYY-MM-DD").
3. Walk steps 4–7 exactly as written.
4. Compare row counts.
5. Delete the drill project.

If anything in steps 4–7 surprises you, fix this runbook before the surprise becomes a real incident.

---

## Edge cases

- **Sequences out of sync:** the dump bumps each identity sequence past `max(id)` after the inserts. If you skip that (e.g. only restore a single table manually), the next app insert will fail with a unique-violation. Run the `setval` line by hand to fix.
- **Single-quote-heavy data in `notes` / `manager_comment` / `session_info`:** the dump's `_sqlEscape` doubles single quotes; PostgreSQL accepts newlines / backslashes / tabs as-is inside standard `'...'` strings. No special handling needed.
- **JSONB columns (`inventory_activity_log.field_changes`, `amc_contract_activity_log.field_changes`):** the dump JSON-stringifies the object, escapes single quotes, and inserts as text — PostgreSQL auto-casts to `jsonb` on column type match.
- **Soft-deleted rows (`is_archived=true` in engagements / amc_contracts / ps_deals):** these are preserved as-is. Restoration carries soft-delete state forward.
- **Storage buckets (certificate files):** Supabase Storage is NOT in this backup — see **Step 5b** for the full export/restore procedure. Short version: the `certificates` bucket holds the PDFs (~37 files, ~16 MB); keep a separate recent export of it next to each `.zip`, and re-upload to the same paths during recovery or the `file_url` links dangle.

---

## When to refresh this runbook

Update this file when:
- A new table is added to the database. Add it to BACKUP_TABLES in `dashboard.js` AND to the verify-counts SQL in Step 7.
- An `auth.users` migration tool ships (then Step 6 changes).
- The schema diverges from `docs/schema.sql` in a way that re-importing the dump would fail. Either re-export the schema or document the gap.
