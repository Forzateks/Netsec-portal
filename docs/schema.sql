-- ═══════════════════════════════════════════════════════════════════
-- NetSec Portal — full database schema
-- Last refreshed: 2026-05-22 for v91 (team_members table + trigger).
-- Originally generated from project rxxcrlobbtlvjgcqgjjm by querying
-- the Postgres catalog (see docs/disaster-recovery.md).
-- DISCIPLINE: refresh this file in the SAME commit as any DDL-changing
-- migration. See memory/schema_sql_sync_discipline.md.
--
-- TARGET: a fresh Supabase project (NOT vanilla Postgres). This file
-- references the auth.users table that Supabase ships by default; on
-- vanilla Postgres the user_profiles FK in section 5 will fail.
--
-- APPLY ORDER inside this file:
--   1. Extensions
--   2. RLS helper functions (current_employee_name, is_manager_user)
--   3. Trigger functions
--   4. Tables (column-only — no FKs yet, so order doesn't matter here)
--   5. Constraints — primary keys, unique, check
--   6. Foreign keys (all tables now exist)
--   7. Indexes
--   8. RLS enable + policies
--   9. Triggers
--
-- USAGE: paste into Supabase Studio → SQL Editor on an empty project
--        and run. Or psql -f docs/schema.sql.
--
-- After this, apply the data dump from a Full Backup .zip
-- (netsec-backup-<DATE>.sql) the same way. See docs/disaster-recovery.md
-- for the full restoration procedure.
-- ═══════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. EXTENSIONS ──────────────────────────────────────────────────
-- Supabase pre-installs supabase_vault; included here as a no-op for
-- vanilla Postgres compatibility. plpgsql is always present.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- ── 2. RLS HELPER FUNCTIONS ────────────────────────────────────────
-- Both are STABLE + SECURITY DEFINER so they can read user_profiles
-- without recursing into their own RLS policies. RLS policies on every
-- other table call into these — they must exist before the policies.

CREATE OR REPLACE FUNCTION public.current_employee_name() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT employee_name FROM public.user_profiles
  WHERE LOWER(email) = LOWER(auth.jwt()->>'email')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_manager_user() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COALESCE(
    (SELECT is_manager FROM public.user_profiles
     WHERE LOWER(email) = LOWER(auth.jwt()->>'email') LIMIT 1),
    FALSE
  );
$$;

-- ── 3. TRIGGER FUNCTIONS ───────────────────────────────────────────

-- Stamp employee_skills.updated_at on every UPDATE.
CREATE OR REPLACE FUNCTION public._employee_skills_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- v91: stamp team_members.updated_at on every UPDATE.
CREATE OR REPLACE FUNCTION public._team_members_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- v93: stamp tasks.updated_at on every UPDATE.
CREATE OR REPLACE FUNCTION public._tasks_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- v112: enforce the manager-approval workflow for task completion.
-- Employees translate 'completed' → 'pending_approval' client-side for a
-- clean UX (and so the v74 .select() smoke-test matches the value they
-- sent). This trigger is the authoritative backstop — any non-manager
-- UPDATE that lands NEW.status='completed' is rewritten here, no matter
-- the prior status. There is no legitimate non-manager transition INTO
-- 'completed'; only managers can complete tasks. SECURITY DEFINER so
-- is_manager_user() resolves in the function's own privilege context,
-- matching the engagements precedent on the same pattern.
CREATE OR REPLACE FUNCTION public.tasks_enforce_approval_flow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.status = 'completed' AND NOT is_manager_user() THEN
    NEW.status := 'pending_approval';
  END IF;
  RETURN NEW;
END;
$$;

-- v72 + v76: defense-in-depth for the engagements UPDATE flow.
-- Server-side stamps tracker_updated_at + updated_by on every update.
-- For non-manager updates, silently reverts every manager-only column to
-- its OLD value. Combined with the engagements_update RLS policy this
-- means an employee can edit only the fields they're supposed to —
-- even if they call the API directly.
CREATE OR REPLACE FUNCTION public.enforce_engagement_employee_edit_perms()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  NEW.tracker_updated_at := now();
  NEW.updated_by         := current_employee_name();

  IF is_manager_user() THEN
    RETURN NEW;
  END IF;

  NEW.status               := OLD.status;
  NEW.owner_employee       := OLD.owner_employee;
  NEW.name                 := OLD.name;
  NEW.type                 := OLD.type;
  NEW.customer_id          := OLD.customer_id;
  NEW.country              := OLD.country;
  NEW.partner              := OLD.partner;
  NEW.start_date           := OLD.start_date;
  NEW.end_date             := OLD.end_date;
  NEW.license_expiry       := OLD.license_expiry;
  NEW.signed_off_on        := OLD.signed_off_on;
  NEW.project_order_no     := OLD.project_order_no;
  NEW.converted_to_project := OLD.converted_to_project;
  NEW.is_archived          := OLD.is_archived;
  NEW.archived_at          := OLD.archived_at;

  RETURN NEW;
END;
$$;

-- ── 4. TABLES ──────────────────────────────────────────────────────
-- Identity columns standardised to GENERATED BY DEFAULT AS IDENTITY —
-- the original schema had a mix of DEFAULT nextval(...) and various
-- identity declarations; this single form behaves the same and avoids
-- the bootstrap problem of creating named sequences before the tables
-- that reference them. The data dump's OVERRIDING SYSTEM VALUE still
-- works (it's a no-op on BY DEFAULT identity columns, required on
-- ALWAYS identity columns).

CREATE TABLE public.user_profiles (
  email text NOT NULL,
  user_id uuid,
  employee_name text NOT NULL,
  is_manager boolean DEFAULT false,
  -- v95: drives the dashboard backup-staleness banner. Only Venkat +
  -- Nasif default to true; backup_log INSERT is gated on this flag.
  is_backup_responsible boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.customers (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  name text NOT NULL,
  status text DEFAULT 'active'::text,
  country text,                              -- v144: UAE / KSA / Oman / … (free text, nullable)
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.vendors (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  name text NOT NULL,
  display_order integer DEFAULT 100,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.product_lines (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  vendor_id bigint,
  name text NOT NULL,
  display_order integer DEFAULT 100,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  is_gulfit_relevant boolean DEFAULT false NOT NULL
);

CREATE TABLE public.engagements (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  customer_id bigint,
  name text NOT NULL,
  type text NOT NULL,
  status text DEFAULT 'active'::text,
  created_by text,
  created_at timestamptz DEFAULT now(),
  country text,
  partner text,
  category text,
  project_order_no text,
  start_date date,
  end_date date,
  tracker_status text,
  orch_version text,
  ec_version text,
  license_expiry date,
  signed_off_on date,
  owner_employee text,
  tracker_remarks text,
  tracker_updated_at timestamptz,
  updated_by text,
  vendor text,
  product_line text,
  converted_to_project boolean DEFAULT false NOT NULL,
  -- v120: on-demand PoC flag. Extracted from the tracker_status dropdown
  -- (where 'On demand request' was a phase) into a dedicated boolean.
  -- POC-only in the UI; column exists on every row but stays false for
  -- non-POC engagements. The tracker_status CHECK constraint still allows
  -- 'On demand request' as a harmless vestige.
  is_on_demand boolean DEFAULT false NOT NULL,
  is_archived boolean DEFAULT false NOT NULL,
  archived_at timestamptz
);

CREATE TABLE public.engagement_milestones (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  engagement_id bigint NOT NULL,
  sequence integer DEFAULT 1 NOT NULL,
  name text NOT NULL,
  target_date date,
  completed_date date,
  status text DEFAULT 'pending'::text NOT NULL,
  target_count integer,
  actual_count integer,
  notes text,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL
);

CREATE TABLE public.amc_contracts (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  customer_id bigint,
  customer_name text NOT NULL,
  partner text,
  region text,
  vendor text,
  git_sales_order text,
  amc_value_usd numeric(12,2),
  amc_start_date date NOT NULL,
  amc_end_date date NOT NULL,
  booking_year integer,
  notes text,
  created_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  is_archived boolean DEFAULT false NOT NULL,
  archived_at timestamptz
);

CREATE TABLE public.amc_contract_engagements (
  contract_id bigint NOT NULL,
  engagement_id bigint NOT NULL,
  linked_at timestamptz DEFAULT now()
);

CREATE TABLE public.amc_contract_activity_log (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  contract_id bigint,
  customer_name text,
  changed_by text NOT NULL,
  action text NOT NULL,
  field_changes jsonb,
  changed_at timestamptz DEFAULT now()
);

CREATE TABLE public.ps_deals (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  client_name text NOT NULL,
  partner text,
  region text,
  mode text,
  vendor text,
  quoted_year integer,
  quoted_month integer,
  awarded_year integer,
  man_days numeric(6,1),
  ps_quoted_tech_usd numeric(12,2),
  ps_quoted_sales_usd numeric(12,2),
  final_ps_value_usd numeric(12,2),
  status text DEFAULT 'quoted'::text NOT NULL,
  consulted_with_tech text,
  remarks text,
  linked_engagement_id bigint,
  created_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  is_archived boolean DEFAULT false NOT NULL,
  archived_at timestamptz,
  -- v181: Gulf IT reference number. Optional, not unique (duplicates warned in the UI).
  git_ref_no text
);

CREATE TABLE public.ps_milestones (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  deal_id bigint NOT NULL,
  sequence_order integer NOT NULL,
  title text NOT NULL,
  amount_usd numeric(12,2),
  payment_received_usd numeric(12,2) DEFAULT 0,
  status text DEFAULT 'not_started'::text NOT NULL,
  expected_completion_date date,
  actual_completion_date date,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  percentage numeric(5,2)
);

CREATE TABLE public.ps_deal_activity_log (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  deal_id bigint,
  client_name text,
  changed_by text NOT NULL,
  action text NOT NULL,
  field_changes jsonb,
  changed_at timestamptz DEFAULT now()
);

CREATE TABLE public.unified_sessions (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  session_date date NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  session_type text NOT NULL,
  engagement_id bigint,
  customer_name text,
  engagement_name text,
  activity_type text,
  session_info text,
  team_members text,
  stake_holders text,
  mode text,
  remarks text,
  total_hours numeric(5,2) DEFAULT 0,
  office_hours numeric(5,2) DEFAULT 0,
  ot_hours numeric(5,2) DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.ot_sessions (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  activity text NOT NULL,
  ot_date date NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  day_name text,
  band text,
  rate text,
  duration_hours numeric(5,2),
  credited_hours numeric(5,2),
  created_at timestamptz DEFAULT now(),
  status text DEFAULT 'approved'::text,
  manager_comment text,
  reviewed_by text,
  reviewed_at timestamptz,
  customer_name text,
  project_name text,
  activity_type text,
  source text DEFAULT 'manual'::text,
  source_session_id bigint,
  on_leave boolean NOT NULL DEFAULT false
);

CREATE TABLE public.annual_leave (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  working_days numeric(4,1) NOT NULL,
  reason text,
  approved_by text,
  leave_type text DEFAULT 'annual'::text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.leave_requests (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  working_days numeric(4,1) NOT NULL,
  reason text,
  status text DEFAULT 'pending'::text,
  manager_comment text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  leave_type text DEFAULT 'annual'::text,
  cancelled_at timestamptz,
  cancelled_by text,
  effective_end_date date,
  status_changed_at timestamptz
);

CREATE TABLE public.comp_off_register (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  date_taken date NOT NULL,
  type text NOT NULL,
  days numeric(3,1) NOT NULL,
  approved_by text,
  remarks text,
  created_at timestamptz DEFAULT now(),
  request_id bigint  -- v202: the comp_off_requests row this day came from (NULL for older approvals)
);

CREATE TABLE public.comp_off_requests (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  request_date date NOT NULL,
  type text NOT NULL,
  days numeric(3,1) NOT NULL,
  related_activity text,
  remarks text,
  status text DEFAULT 'pending'::text,
  manager_comment text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  end_date date,    -- v202: last day of a multi-day request (NULL / = request_date for one day)
  dates date[]      -- v202: every day the request covers; NULL on older single-day rows
);

CREATE TABLE public.inventory (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  serial_number text NOT NULL,
  model_no text,
  audit_location text,
  availability_status text DEFAULT 'Available'::text,
  rail_kit text DEFAULT 'N/A'::text,
  ids_ps text DEFAULT 'N/A'::text,
  current_location text,
  current_partner text,
  current_end_user text,
  previous_location text,
  version text,
  remarks text,
  audit_date date,
  last_updated_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- v183: Project Tracker activity log. Append-only (SELECT + INSERT only).
CREATE TABLE public.engagement_activity_log (
  id              bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  engagement_id   bigint,
  engagement_name text,
  changed_by      text NOT NULL,
  action          text NOT NULL,
  field_changes   jsonb,
  changed_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.inventory_activity_log (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  device_id bigint,
  serial_number text,
  changed_by text NOT NULL,
  action text NOT NULL,
  field_changes jsonb,
  changed_at timestamptz DEFAULT now()
);

CREATE TABLE public.certificates (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  name text NOT NULL,
  issue_date date NOT NULL,
  expiry_date date NOT NULL,
  file_url text NOT NULL,
  file_name text,
  uploaded_at timestamptz DEFAULT now() NOT NULL,
  is_gulfit_relevant boolean DEFAULT false NOT NULL
);

CREATE TABLE public.employee_skills (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee_name text NOT NULL,
  product_line_id bigint NOT NULL,
  level text NOT NULL,
  last_used_year integer,
  last_used_month integer,
  notes text,
  created_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE public.kb_articles (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  title text NOT NULL,
  category text,
  tags text,
  content text NOT NULL,
  file_url text,
  submitted_by text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE public.notifications (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  recipient text NOT NULL,
  type text NOT NULL,
  message text NOT NULL,
  reference_id bigint,
  read_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE public.dashboard_alert_snoozes (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  user_email text NOT NULL,
  alert_type text NOT NULL,
  alert_ref_id bigint NOT NULL,
  snoozed_at timestamptz DEFAULT now() NOT NULL,
  snoozed_until timestamptz NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL
);

-- v91: team members migrated from data/team.json. JSON file kept as
-- offline fallback in js/features/team.js (DB-first, JSON-fallback).
CREATE TABLE public.team_members (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL,
  section text NOT NULL,
  email text,
  phone text,
  country text NOT NULL,
  photo_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- v93: general task list. Multi-owner via task_assignments junction.
-- Status check + priority check defined in section 5.
CREATE TABLE public.tasks (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  title text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'medium'::text,
  status text NOT NULL DEFAULT 'yet_to_start'::text,
  start_date date,
  eta_date date,
  end_date date,
  remarks text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_archived boolean NOT NULL DEFAULT false,
  archived_at timestamptz
);

CREATE TABLE public.task_assignments (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  task_id bigint NOT NULL,
  assigned_to text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now()
);

-- v94: Recurring task templates. Templates produce instances in the
-- public.tasks table; the link is tasks.template_id (added below as
-- ALTER) + tasks.frequency + tasks.period_key. last_generated_for is
-- diagnostic only — the authoritative dedup is the unique partial index
-- idx_tasks_template_period in section 7.
CREATE TABLE public.task_templates (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  title text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'medium'::text,
  frequency text NOT NULL,
  remarks text,
  is_active boolean NOT NULL DEFAULT true,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_generated_for text
);

CREATE TABLE public.task_template_assignees (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  template_id bigint NOT NULL,
  assigned_to text NOT NULL
);

-- v94: extend tasks with provenance for generated instances.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS template_id bigint,
  ADD COLUMN IF NOT EXISTS frequency text NOT NULL DEFAULT 'general'::text,
  ADD COLUMN IF NOT EXISTS period_key text;

-- v95: append-only audit log of every Full Backup .zip download.
-- Used by the dashboard staleness banner + Admin Tools "Last backup"
-- pill. No DELETE/UPDATE policies — log is intentionally immutable.
CREATE TABLE public.backup_log (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  taken_by text NOT NULL,
  taken_by_email text NOT NULL,
  taken_at timestamptz NOT NULL DEFAULT now(),
  file_size_bytes bigint,
  table_count integer,
  row_count integer,
  notes text
);

-- v167: Rollout Tracker. Tracks physical SITES against a customer's scope of
-- work — distinct from `engagements`, which tracks delivery phases. Sites are
-- rows so every count in the report is a COUNT and the category breakdown can
-- never drift out of step with the totals.
CREATE TABLE public.rollout_projects (
  id            bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  name          text NOT NULL,
  customer_name text,
  sow_date      date,
  is_archived   boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rollout_sites (
  id              bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  project_id      bigint NOT NULL,
  site_name       text NOT NULL,
  country         text NOT NULL,
  city            text,
  -- lowercase with underscores, matching the unified_sessions.session_type
  -- convention; a CHECK rejects capitalised values.
  site_type       text NOT NULL,
  in_sow          boolean NOT NULL DEFAULT true,
  status          text NOT NULL DEFAULT 'pending',
  completed_on    date,
  mpls_configured boolean NOT NULL DEFAULT false,
  mpls_on         date,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      text
);

-- v171: audit trail for rollout site changes. Same shape as the inventory /
-- amc_contract / ps_deal activity logs. site_id carries NO foreign key on
-- purpose: the log must outlive the site it describes, and site_name/country
-- are denormalised so history stays readable after a rename or a delete.
CREATE TABLE public.rollout_site_activity_log (
  id            bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  site_id       bigint,
  site_name     text,
  country       text,
  changed_by    text NOT NULL,
  action        text NOT NULL,
  field_changes jsonb,
  changed_at    timestamptz NOT NULL DEFAULT now()
);

-- ── 5. PRIMARY KEYS / UNIQUE / CHECK ───────────────────────────────

ALTER TABLE public.user_profiles            ADD CONSTRAINT user_profiles_pkey            PRIMARY KEY (email);
ALTER TABLE public.user_profiles            ADD CONSTRAINT user_profiles_user_id_key    UNIQUE (user_id);

ALTER TABLE public.customers                ADD CONSTRAINT customers_pkey               PRIMARY KEY (id);
ALTER TABLE public.customers                ADD CONSTRAINT customers_name_key           UNIQUE (name);

ALTER TABLE public.vendors                  ADD CONSTRAINT vendors_pkey                 PRIMARY KEY (id);
ALTER TABLE public.vendors                  ADD CONSTRAINT vendors_name_key             UNIQUE (name);

ALTER TABLE public.product_lines            ADD CONSTRAINT product_lines_pkey           PRIMARY KEY (id);
ALTER TABLE public.product_lines            ADD CONSTRAINT product_lines_vendor_id_name_key UNIQUE (vendor_id, name);

ALTER TABLE public.engagements              ADD CONSTRAINT engagements_pkey             PRIMARY KEY (id);
ALTER TABLE public.engagements              ADD CONSTRAINT engagements_customer_id_name_type_key UNIQUE (customer_id, name, type);
-- v128: 'other' added as a catch-all engagement type for work that doesn't
-- fit the 5 standard categories. Falls through to the project waterfall
-- phase list and the default delivery activity list in the UI; renders
-- with a grey .trk-type-other badge.
ALTER TABLE public.engagements              ADD CONSTRAINT engagements_type_check
  CHECK (type = ANY (ARRAY['project'::text, 'poc'::text, 'amc'::text, 'support'::text, 'presales'::text, 'other'::text]));
-- v108: expanded to include POC-specific phases. The union covers both
-- project waterfall (15 stages) and POC-specific cycle (10 stages, some
-- shared with project list like 'Yet to start', 'Troubleshooting',
-- 'On demand request'). UI type-branches via tracker.js _trkPhasesFor;
-- DB allows both lists in the same column so the union is 22 distinct
-- values (3 are shared between the two lists).
-- v159: 'Quoted' added to the project waterfall (non-POC list only) as the
-- commercial step between 'Yet to start' and 'Hardware Delivery'.
ALTER TABLE public.engagements              ADD CONSTRAINT engagements_tracker_status_check
  CHECK ((tracker_status IS NULL) OR (tracker_status = ANY (ARRAY[
    'Yet to start'::text, 'Quoted'::text, 'Kick-off'::text, 'HLD Discussion'::text, 'HLD Documentation'::text,
    'LLD Discussion'::text, 'LLD Documentation'::text, 'Initial Configuration'::text,
    'Pilot Sites Rollout'::text, 'Migration'::text, 'KT / Training'::text,
    'As-Built Documentation'::text, 'Troubleshooting'::text, 'On demand request'::text,
    'Hardware Delivery'::text, 'PoC License Document'::text, 'Design Discussion'::text,
    'Initial Config'::text, 'PoC Branch Migration'::text, 'PoC Report'::text, 'Commercial Process'::text,
    'Hardware Retrieval'::text])));  -- v139: PoC close-out phase

ALTER TABLE public.engagement_milestones    ADD CONSTRAINT engagement_milestones_pkey   PRIMARY KEY (id);
ALTER TABLE public.engagement_milestones    ADD CONSTRAINT engagement_milestones_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text, 'blocked'::text]));

ALTER TABLE public.amc_contracts            ADD CONSTRAINT amc_contracts_pkey           PRIMARY KEY (id);
ALTER TABLE public.amc_contract_engagements ADD CONSTRAINT amc_contract_engagements_pkey PRIMARY KEY (contract_id, engagement_id);
ALTER TABLE public.amc_contract_activity_log ADD CONSTRAINT amc_contract_activity_log_pkey PRIMARY KEY (id);

ALTER TABLE public.ps_deals                 ADD CONSTRAINT ps_deals_pkey                PRIMARY KEY (id);
ALTER TABLE public.ps_deals                 ADD CONSTRAINT ps_deals_status_chk
  CHECK (status = ANY (ARRAY['quoted'::text, 'won'::text, 'in_progress'::text, 'completed'::text, 'lost'::text, 'cancelled'::text]));
ALTER TABLE public.ps_deals                 ADD CONSTRAINT ps_deals_quoted_month_chk
  CHECK ((quoted_month IS NULL) OR ((quoted_month >= 1) AND (quoted_month <= 12)));

ALTER TABLE public.ps_milestones            ADD CONSTRAINT ps_milestones_pkey           PRIMARY KEY (id);
ALTER TABLE public.ps_milestones            ADD CONSTRAINT ps_milestones_status_chk
  CHECK (status = ANY (ARRAY['not_started'::text, 'active'::text, 'awaiting_signoff'::text, 'awaiting_payment'::text, 'completed'::text]));
ALTER TABLE public.ps_milestones            ADD CONSTRAINT ps_milestones_percentage_range
  CHECK ((percentage IS NULL) OR ((percentage >= 0::numeric) AND (percentage <= 100::numeric)));
ALTER TABLE public.ps_deal_activity_log     ADD CONSTRAINT ps_deal_activity_log_pkey    PRIMARY KEY (id);

ALTER TABLE public.unified_sessions         ADD CONSTRAINT unified_sessions_pkey        PRIMARY KEY (id);
-- v128: kept in lockstep with engagements_type_check — sessions logged
-- against an 'other' engagement need 'other' as a valid session_type too.
ALTER TABLE public.unified_sessions         ADD CONSTRAINT unified_sessions_session_type_check
  CHECK (session_type = ANY (ARRAY['project'::text, 'poc'::text, 'amc'::text, 'support'::text, 'internal'::text, 'presales'::text, 'customer_testing'::text, 'other'::text]));

ALTER TABLE public.ot_sessions              ADD CONSTRAINT ot_sessions_pkey             PRIMARY KEY (id);

ALTER TABLE public.annual_leave             ADD CONSTRAINT annual_leave_pkey            PRIMARY KEY (id);

ALTER TABLE public.leave_requests           ADD CONSTRAINT leave_requests_pkey          PRIMARY KEY (id);
ALTER TABLE public.leave_requests           ADD CONSTRAINT leave_requests_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'needs_review'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text]));

ALTER TABLE public.comp_off_register        ADD CONSTRAINT comp_off_register_pkey       PRIMARY KEY (id);
ALTER TABLE public.comp_off_requests        ADD CONSTRAINT comp_off_requests_pkey       PRIMARY KEY (id);

ALTER TABLE public.inventory                ADD CONSTRAINT inventory_pkey               PRIMARY KEY (id);
ALTER TABLE public.inventory                ADD CONSTRAINT inventory_serial_number_key  UNIQUE (serial_number);

ALTER TABLE public.inventory_activity_log   ADD CONSTRAINT inventory_activity_log_pkey  PRIMARY KEY (id);

ALTER TABLE public.certificates             ADD CONSTRAINT certificates_pkey            PRIMARY KEY (id);

ALTER TABLE public.employee_skills          ADD CONSTRAINT employee_skills_pkey         PRIMARY KEY (id);
ALTER TABLE public.employee_skills          ADD CONSTRAINT employee_skills_employee_name_product_line_id_key UNIQUE (employee_name, product_line_id);
ALTER TABLE public.employee_skills          ADD CONSTRAINT employee_skills_level_chk
  CHECK (level = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'expert'::text, 'na'::text, 'to_be_trained'::text, 'under_training'::text]));
ALTER TABLE public.employee_skills          ADD CONSTRAINT employee_skills_month_chk
  CHECK ((last_used_month IS NULL) OR ((last_used_month >= 1) AND (last_used_month <= 12)));
ALTER TABLE public.employee_skills          ADD CONSTRAINT employee_skills_lastused_pair
  CHECK (((last_used_year IS NULL) AND (last_used_month IS NULL)) OR ((last_used_year IS NOT NULL) AND (last_used_month IS NOT NULL)));

ALTER TABLE public.kb_articles              ADD CONSTRAINT kb_articles_pkey             PRIMARY KEY (id);
ALTER TABLE public.notifications            ADD CONSTRAINT notifications_pkey           PRIMARY KEY (id);

ALTER TABLE public.dashboard_alert_snoozes  ADD CONSTRAINT dashboard_alert_snoozes_pkey PRIMARY KEY (id);
ALTER TABLE public.dashboard_alert_snoozes  ADD CONSTRAINT dashboard_alert_snoozes_user_email_alert_type_alert_ref_id_key
  UNIQUE (user_email, alert_type, alert_ref_id);

ALTER TABLE public.team_members             ADD CONSTRAINT team_members_pkey             PRIMARY KEY (id);
ALTER TABLE public.team_members             ADD CONSTRAINT team_members_section_check
  CHECK (section IN ('sales', 'presales', 'post_sales_technical'));
ALTER TABLE public.team_members             ADD CONSTRAINT team_members_country_check
  CHECK (country IN ('UAE', 'KSA'));

ALTER TABLE public.tasks                    ADD CONSTRAINT tasks_pkey                  PRIMARY KEY (id);
ALTER TABLE public.tasks                    ADD CONSTRAINT tasks_priority_check
  CHECK (priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'urgent'::text]));
-- v112: status set expanded with 'pending_approval' for the manager-approval
-- workflow on task completion. Employees translate 'completed' →
-- 'pending_approval' client-side; the BEFORE UPDATE trigger
-- tasks_enforce_approval_flow (see Triggers section below) is the
-- authoritative gate that blocks employee bypass attempts.
ALTER TABLE public.tasks                    ADD CONSTRAINT tasks_status_check
  CHECK (status = ANY (ARRAY['yet_to_start'::text, 'ongoing'::text, 'pending_approval'::text, 'completed'::text, 'cancelled'::text]));

ALTER TABLE public.task_assignments         ADD CONSTRAINT task_assignments_pkey       PRIMARY KEY (id);
ALTER TABLE public.task_assignments         ADD CONSTRAINT task_assignments_task_id_assigned_to_key UNIQUE (task_id, assigned_to);

-- v94: tasks.frequency check (extends section-5 tasks block).
ALTER TABLE public.tasks                    ADD CONSTRAINT tasks_frequency_check
  CHECK (frequency IN ('general','daily','weekly','monthly','quarterly'));

ALTER TABLE public.task_templates           ADD CONSTRAINT task_templates_pkey         PRIMARY KEY (id);
ALTER TABLE public.task_templates           ADD CONSTRAINT task_templates_priority_check
  CHECK (priority IN ('low', 'medium', 'high', 'urgent'));
ALTER TABLE public.task_templates           ADD CONSTRAINT task_templates_frequency_check
  CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly'));

ALTER TABLE public.task_template_assignees  ADD CONSTRAINT task_template_assignees_pkey PRIMARY KEY (id);
ALTER TABLE public.task_template_assignees  ADD CONSTRAINT task_template_assignees_template_id_assigned_to_key UNIQUE (template_id, assigned_to);

ALTER TABLE public.backup_log               ADD CONSTRAINT backup_log_pkey             PRIMARY KEY (id);

-- ── 6. FOREIGN KEYS ────────────────────────────────────────────────

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.product_lines
  ADD CONSTRAINT product_lines_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE CASCADE;

ALTER TABLE public.engagements
  ADD CONSTRAINT engagements_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id);

ALTER TABLE public.engagement_milestones
  ADD CONSTRAINT engagement_milestones_engagement_id_fkey FOREIGN KEY (engagement_id) REFERENCES public.engagements(id) ON DELETE CASCADE;

ALTER TABLE public.amc_contracts
  ADD CONSTRAINT amc_contracts_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE RESTRICT;

ALTER TABLE public.amc_contract_engagements
  ADD CONSTRAINT amc_contract_engagements_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.amc_contracts(id) ON DELETE CASCADE;
ALTER TABLE public.amc_contract_engagements
  ADD CONSTRAINT amc_contract_engagements_engagement_id_fkey FOREIGN KEY (engagement_id) REFERENCES public.engagements(id) ON DELETE CASCADE;

ALTER TABLE public.ps_deals
  ADD CONSTRAINT ps_deals_linked_engagement_id_fkey FOREIGN KEY (linked_engagement_id) REFERENCES public.engagements(id) ON DELETE SET NULL;

ALTER TABLE public.ps_milestones
  ADD CONSTRAINT ps_milestones_deal_id_fkey FOREIGN KEY (deal_id) REFERENCES public.ps_deals(id) ON DELETE CASCADE;

ALTER TABLE public.unified_sessions
  ADD CONSTRAINT unified_sessions_engagement_id_fkey FOREIGN KEY (engagement_id) REFERENCES public.engagements(id) ON DELETE SET NULL;

ALTER TABLE public.employee_skills
  ADD CONSTRAINT employee_skills_product_line_id_fkey FOREIGN KEY (product_line_id) REFERENCES public.product_lines(id) ON DELETE RESTRICT;

ALTER TABLE public.task_assignments
  ADD CONSTRAINT task_assignments_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;

-- v94: link instance → template. SET NULL preserves history if a
-- template is hard-deleted (Phase 2 only soft-deletes via is_active).
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.task_templates(id) ON DELETE SET NULL;

ALTER TABLE public.task_template_assignees
  ADD CONSTRAINT task_template_assignees_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.task_templates(id) ON DELETE CASCADE;

-- ── 7. INDEXES ─────────────────────────────────────────────────────

CREATE UNIQUE INDEX idx_customers_name_unique         ON public.customers              USING btree (upper(TRIM(BOTH FROM name)));

CREATE INDEX idx_engagements_is_archived              ON public.engagements            USING btree (is_archived);
CREATE INDEX idx_engagement_milestones_engagement_id  ON public.engagement_milestones  USING btree (engagement_id);

CREATE INDEX idx_amc_contracts_customer               ON public.amc_contracts          USING btree (customer_id);
CREATE INDEX idx_amc_contracts_end_date               ON public.amc_contracts          USING btree (amc_end_date);
CREATE INDEX idx_amc_contracts_booking_year           ON public.amc_contracts          USING btree (booking_year);
CREATE INDEX idx_amc_contracts_is_archived            ON public.amc_contracts          USING btree (is_archived);
CREATE INDEX idx_amc_contract_engagements_engagement  ON public.amc_contract_engagements USING btree (engagement_id);

CREATE INDEX idx_ps_deals_client                      ON public.ps_deals               USING btree (client_name);
CREATE INDEX idx_ps_deals_engagement                  ON public.ps_deals               USING btree (linked_engagement_id);
CREATE INDEX idx_ps_deals_status                      ON public.ps_deals               USING btree (status);
CREATE INDEX idx_ps_deals_is_archived                 ON public.ps_deals               USING btree (is_archived);
CREATE INDEX idx_ps_milestones_deal                   ON public.ps_milestones          USING btree (deal_id);
CREATE INDEX idx_ps_milestones_status                 ON public.ps_milestones          USING btree (status);

CREATE INDEX idx_unified_sessions_session_date        ON public.unified_sessions       USING btree (session_date);

CREATE INDEX idx_certificates_employee                ON public.certificates           USING btree (employee);
CREATE INDEX idx_certificates_expiry                  ON public.certificates           USING btree (expiry_date);
CREATE INDEX idx_certificates_is_gulfit_relevant      ON public.certificates           USING btree (is_gulfit_relevant) WHERE (is_gulfit_relevant = true);

CREATE INDEX idx_employee_skills_employee             ON public.employee_skills        USING btree (employee_name);
CREATE INDEX idx_employee_skills_product_line         ON public.employee_skills        USING btree (product_line_id);

CREATE INDEX notifications_recipient_unread           ON public.notifications          USING btree (recipient, read_at);

CREATE INDEX idx_dashboard_alert_snoozes_user_until   ON public.dashboard_alert_snoozes USING btree (user_email, snoozed_until);

-- v91: partial index — only rows the app actually queries (is_active=true).
CREATE INDEX idx_team_members_section_sort            ON public.team_members           USING btree (section, sort_order) WHERE (is_active = true);

-- v93: tasks list is filtered by is_archived=false then sorted by created_at
-- desc; the partial indexes match that exact query shape.
CREATE INDEX idx_tasks_created_at                     ON public.tasks                  USING btree (created_at DESC) WHERE (is_archived = false);
CREATE INDEX idx_tasks_status                         ON public.tasks                  USING btree (status) WHERE (is_archived = false);
CREATE INDEX idx_task_assignments_task_id             ON public.task_assignments       USING btree (task_id);
CREATE INDEX idx_task_assignments_assigned_to         ON public.task_assignments       USING btree (assigned_to);

-- v94: filter by frequency + active when generating instances.
CREATE INDEX idx_task_templates_active                ON public.task_templates         USING btree (frequency, is_active) WHERE (is_active = true);
CREATE INDEX idx_template_assignees_template          ON public.task_template_assignees USING btree (template_id);
-- Dedup guard for generated instances: at most one per template per period.
CREATE UNIQUE INDEX idx_tasks_template_period         ON public.tasks                  USING btree (template_id, period_key) WHERE (template_id IS NOT NULL);

-- v95: ordered scan for "most recent backup" + the dashboard banner query.
CREATE INDEX idx_backup_log_taken_at                  ON public.backup_log             USING btree (taken_at DESC);

-- ── 8. ROW-LEVEL SECURITY ──────────────────────────────────────────
-- Every table has RLS enabled. Policies fall into three patterns:
--   (a) "_authed"   — auth.role() = 'authenticated' (Step 1 RLS, broad).
--   (b) "own/manager" — employee = current_employee_name() OR
--                       is_manager_user() (Step 2 RLS, per-row ownership).
--   (c) manager-only — is_manager_user() (catalog-style tables).
-- See docs/security/rls_step2_per_row_ownership.sql for context.

-- Enable RLS on every table
ALTER TABLE public.user_profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_lines           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.engagements             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.engagement_milestones   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amc_contracts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amc_contract_engagements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amc_contract_activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ps_deals                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ps_milestones           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ps_deal_activity_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unified_sessions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ot_sessions             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annual_leave            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comp_off_register       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comp_off_requests       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_activity_log  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_skills         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_articles             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_alert_snoozes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_assignments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_templates          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_template_assignees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_log              ENABLE ROW LEVEL SECURITY;
-- v167: Rollout Tracker constraints + indexes.
ALTER TABLE public.rollout_projects ADD CONSTRAINT rollout_projects_pkey PRIMARY KEY (id);
ALTER TABLE public.rollout_sites    ADD CONSTRAINT rollout_sites_pkey    PRIMARY KEY (id);
ALTER TABLE public.rollout_sites    ADD CONSTRAINT rollout_sites_project_fk
  FOREIGN KEY (project_id) REFERENCES public.rollout_projects(id) ON DELETE CASCADE;
ALTER TABLE public.rollout_sites    ADD CONSTRAINT rollout_sites_site_type_check
  CHECK (site_type = ANY (ARRAY['store'::text,'office'::text,'warehouse'::text,
                                'interlinked'::text,'dc_dr'::text,'cloud'::text]));
ALTER TABLE public.rollout_sites    ADD CONSTRAINT rollout_sites_status_check
  CHECK (status = ANY (ARRAY['pending'::text,'done'::text]));
-- A re-run of the import must not silently duplicate the site list.
CREATE UNIQUE INDEX rollout_sites_unique_site        ON public.rollout_sites (project_id, site_name, site_type);
CREATE INDEX idx_rollout_sites_project_country       ON public.rollout_sites (project_id, country);
CREATE INDEX idx_rollout_sites_project_status        ON public.rollout_sites (project_id, status);

ALTER TABLE public.rollout_projects        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rollout_sites           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rollout_site_activity_log ADD CONSTRAINT rollout_site_activity_log_pkey PRIMARY KEY (id);
CREATE INDEX idx_rollout_log_changed_at ON public.rollout_site_activity_log (changed_at DESC);
CREATE INDEX idx_rollout_log_site       ON public.rollout_site_activity_log (site_id);
ALTER TABLE public.rollout_site_activity_log ENABLE ROW LEVEL SECURITY;


-- user_profiles
CREATE POLICY user_profiles_authed ON public.user_profiles FOR ALL
  USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- customers (v173: insert open to any signed-in user so POC work can be
-- registered from Log Session; update/delete narrowed to managers, closing
-- the gap where any employee could edit or delete a customer)
CREATE POLICY customers_select ON public.customers FOR SELECT TO authenticated USING (true);
CREATE POLICY customers_insert ON public.customers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY customers_update ON public.customers FOR UPDATE TO authenticated
  USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY customers_delete ON public.customers FOR DELETE TO authenticated
  USING (is_manager_user());

-- vendors
CREATE POLICY vendors_select_authenticated ON public.vendors FOR SELECT TO authenticated USING (true);
CREATE POLICY vendors_insert_manager       ON public.vendors FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY vendors_update_manager       ON public.vendors FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY vendors_delete_manager       ON public.vendors FOR DELETE TO authenticated USING (is_manager_user());

-- product_lines
CREATE POLICY product_lines_select_authenticated ON public.product_lines FOR SELECT TO authenticated USING (true);
CREATE POLICY product_lines_insert_manager       ON public.product_lines FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY product_lines_update_manager       ON public.product_lines FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY product_lines_delete_manager       ON public.product_lines FOR DELETE TO authenticated USING (is_manager_user());

-- engagements
CREATE POLICY engagements_select ON public.engagements FOR SELECT USING (auth.role() = 'authenticated');
-- v173: employees may create POC and Pre-Sales engagements under their own
-- name so the work can be logged the day it starts. Both types routinely
-- begin before the customer is registered. Everything else stays
-- manager-only, and created_by must be the caller's own employee name.
CREATE POLICY engagements_insert ON public.engagements FOR INSERT TO authenticated
  WITH CHECK (
    is_manager_user()
    OR (type IN ('poc','presales') AND created_by = current_employee_name())
  );
CREATE POLICY engagements_update ON public.engagements FOR UPDATE USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY engagements_delete ON public.engagements FOR DELETE USING (is_manager_user());

-- engagement_milestones
CREATE POLICY milestones_read_all        ON public.engagement_milestones FOR SELECT TO authenticated USING (true);
CREATE POLICY milestones_insert_manager  ON public.engagement_milestones FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY milestones_update_manager  ON public.engagement_milestones FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY milestones_delete_manager  ON public.engagement_milestones FOR DELETE TO authenticated USING (is_manager_user());

-- amc_contracts
CREATE POLICY amc_contracts_select_authenticated ON public.amc_contracts FOR SELECT TO authenticated USING (true);
CREATE POLICY amc_contracts_insert_manager       ON public.amc_contracts FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY amc_contracts_update_manager       ON public.amc_contracts FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY amc_contracts_delete_manager       ON public.amc_contracts FOR DELETE TO authenticated USING (is_manager_user());

-- amc_contract_engagements
CREATE POLICY amc_contract_engagements_select_authenticated ON public.amc_contract_engagements FOR SELECT TO authenticated USING (true);
CREATE POLICY amc_contract_engagements_insert_manager       ON public.amc_contract_engagements FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY amc_contract_engagements_delete_manager       ON public.amc_contract_engagements FOR DELETE TO authenticated USING (is_manager_user());

-- amc_contract_activity_log — no UPDATE/DELETE policy anywhere below: RLS
-- denies both by default, making this log genuinely append-only/tamper-proof.
-- v152 follow-up: INSERT also binds changed_by = current_employee_name(),
-- so a manager can't attribute a log row to someone else — closes the gap
-- where changed_by/changed_at were otherwise fully client-controlled.
CREATE POLICY amc_contract_activity_log_select_authenticated ON public.amc_contract_activity_log FOR SELECT TO authenticated USING (true);
CREATE POLICY amc_contract_activity_log_insert_manager       ON public.amc_contract_activity_log FOR INSERT TO authenticated WITH CHECK (is_manager_user() AND changed_by = current_employee_name());

-- ps_deals
CREATE POLICY "ps_deals manager only"      ON public.ps_deals      FOR ALL TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());

-- ps_milestones
CREATE POLICY "ps_milestones manager only" ON public.ps_milestones FOR ALL TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());

-- ps_deal_activity_log — SELECT is manager-gated (unlike amc_contract_activity_log's
-- open SELECT) because ps_deals itself has no open-read policy, only the FOR ALL
-- manager-only one above. No UPDATE/DELETE policy anywhere below: RLS denies both
-- by default. INSERT binds changed_by = current_employee_name() from the start
-- (amc_contract_activity_log needed a follow-up fix for this after its final review).
CREATE POLICY ps_deal_activity_log_select_manager ON public.ps_deal_activity_log FOR SELECT TO authenticated USING (is_manager_user());
CREATE POLICY ps_deal_activity_log_insert_manager ON public.ps_deal_activity_log FOR INSERT TO authenticated WITH CHECK (is_manager_user() AND changed_by = current_employee_name());

-- unified_sessions — self-or-manager on writes; any authed can read
CREATE POLICY unified_sessions_select ON public.unified_sessions FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY unified_sessions_insert ON public.unified_sessions FOR INSERT WITH CHECK (is_manager_user() OR (employee = current_employee_name()));
CREATE POLICY unified_sessions_update ON public.unified_sessions FOR UPDATE USING (is_manager_user() OR (employee = current_employee_name())) WITH CHECK (is_manager_user() OR (employee = current_employee_name()));
CREATE POLICY unified_sessions_delete ON public.unified_sessions FOR DELETE USING (is_manager_user() OR (employee = current_employee_name()));

-- ot_sessions
CREATE POLICY ot_sessions_authed ON public.ot_sessions FOR ALL
  USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- annual_leave / leave_requests / comp_off_register / comp_off_requests
CREATE POLICY annual_leave_authed       ON public.annual_leave       FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY leave_requests_authed     ON public.leave_requests     FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY comp_off_register_authed  ON public.comp_off_register  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY comp_off_requests_authed  ON public.comp_off_requests  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- inventory
CREATE POLICY inventory_authed              ON public.inventory              FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- inventory_activity_log — v152: was a single FOR ALL policy (any
-- authenticated user could UPDATE/DELETE existing rows), which
-- contradicted CLAUDE.md's claim that this table is append-only. Split
-- into SELECT + INSERT only; no UPDATE/DELETE policy means RLS denies
-- both by default, matching the new amc_contract_activity_log pattern.
CREATE POLICY engagement_activity_log_select_authenticated ON public.engagement_activity_log FOR SELECT TO authenticated USING (true);
CREATE POLICY engagement_activity_log_insert_authenticated ON public.engagement_activity_log FOR INSERT TO authenticated WITH CHECK (changed_by = current_employee_name());

CREATE POLICY inventory_activity_log_select_authenticated ON public.inventory_activity_log FOR SELECT TO authenticated USING (true);
CREATE POLICY inventory_activity_log_insert_authenticated ON public.inventory_activity_log FOR INSERT TO authenticated WITH CHECK (true);

-- certificates — self-or-manager
CREATE POLICY certificates_select_own_or_manager ON public.certificates FOR SELECT TO authenticated USING ((employee = current_employee_name()) OR is_manager_user());
CREATE POLICY certificates_insert_own            ON public.certificates FOR INSERT TO authenticated WITH CHECK (employee = current_employee_name());
CREATE POLICY certificates_update_own_or_manager ON public.certificates FOR UPDATE TO authenticated USING ((employee = current_employee_name()) OR is_manager_user()) WITH CHECK ((employee = current_employee_name()) OR is_manager_user());
CREATE POLICY certificates_delete_own_or_manager ON public.certificates FOR DELETE TO authenticated USING ((employee = current_employee_name()) OR is_manager_user());

-- employee_skills — manager-only
CREATE POLICY "skills manager all" ON public.employee_skills FOR ALL TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());

-- kb_articles
CREATE POLICY kb_authed ON public.kb_articles FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- notifications — recipient-scoped
CREATE POLICY notifications_select ON public.notifications FOR SELECT USING (recipient = current_employee_name());
CREATE POLICY notifications_insert ON public.notifications FOR INSERT WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY notifications_update ON public.notifications FOR UPDATE USING (recipient = current_employee_name()) WITH CHECK (recipient = current_employee_name());

-- dashboard_alert_snoozes — per-user via JWT email
CREATE POLICY dashboard_alert_snoozes_select_own ON public.dashboard_alert_snoozes FOR SELECT TO authenticated USING (lower(user_email) = lower(auth.jwt() ->> 'email'));
CREATE POLICY dashboard_alert_snoozes_insert_own ON public.dashboard_alert_snoozes FOR INSERT TO authenticated WITH CHECK (lower(user_email) = lower(auth.jwt() ->> 'email'));
CREATE POLICY dashboard_alert_snoozes_update_own ON public.dashboard_alert_snoozes FOR UPDATE TO authenticated USING (lower(user_email) = lower(auth.jwt() ->> 'email')) WITH CHECK (lower(user_email) = lower(auth.jwt() ->> 'email'));
CREATE POLICY dashboard_alert_snoozes_delete_own ON public.dashboard_alert_snoozes FOR DELETE TO authenticated USING (lower(user_email) = lower(auth.jwt() ->> 'email'));

-- team_members — broad authenticated read, manager-only write (v91).
CREATE POLICY team_members_select_authenticated ON public.team_members FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY team_members_insert_manager       ON public.team_members FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY team_members_update_manager       ON public.team_members FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY team_members_delete_manager       ON public.team_members FOR DELETE TO authenticated USING (is_manager_user());

-- tasks (v93) — any authenticated user reads; manager-only create/archive;
-- manager OR any assignee can UPDATE (frontend restricts which fields).
CREATE POLICY tasks_select_authenticated ON public.tasks FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
-- v111: relaxed from manager-only INSERT. Employees can now create one-off
-- tasks attributed to themselves (created_by must match the JWT email's
-- employee_name). Managers retain create-as-anyone. Recurring tasks still
-- gated separately via task_templates_insert_manager.
CREATE POLICY tasks_insert_authenticated_self ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (auth.role() = 'authenticated' AND (created_by = current_employee_name() OR is_manager_user()));
CREATE POLICY tasks_update_manager_or_assignee ON public.tasks FOR UPDATE TO authenticated
  USING (is_manager_user() OR (EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = tasks.id AND ta.assigned_to = current_employee_name())))
  WITH CHECK (is_manager_user() OR (EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = tasks.id AND ta.assigned_to = current_employee_name())));
CREATE POLICY tasks_delete_manager       ON public.tasks FOR DELETE TO authenticated USING (is_manager_user());

-- task_assignments (v93) — manager-managed junction. Authenticated read so
-- the join used by tasks_update_manager_or_assignee works for non-managers.
CREATE POLICY task_assignments_select_authenticated ON public.task_assignments FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
-- v111: relaxed parallel to tasks_insert_authenticated_self. Any authed
-- user can INSERT an assignment row, but only for a task they created
-- (or as manager). Prevents an employee from sneaking an assignment onto
-- someone else's task.
CREATE POLICY task_assignments_insert_authenticated ON public.task_assignments FOR INSERT TO authenticated
  WITH CHECK (
    auth.role() = 'authenticated'
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_assignments.task_id
        AND (t.created_by = current_employee_name() OR is_manager_user())
    )
  );
CREATE POLICY task_assignments_delete_manager       ON public.task_assignments FOR DELETE TO authenticated USING (is_manager_user());

-- task_templates (v94) — authenticated read, manager-only write.
CREATE POLICY task_templates_select_authenticated ON public.task_templates FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY task_templates_insert_manager       ON public.task_templates FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY task_templates_update_manager       ON public.task_templates FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY task_templates_delete_manager       ON public.task_templates FOR DELETE TO authenticated USING (is_manager_user());

-- task_template_assignees (v94) — authenticated read (needed for embed
-- when generating instances), manager-only insert/delete. No UPDATE
-- policy — assignment edits happen via delete + re-insert.
CREATE POLICY template_assignees_select_authenticated ON public.task_template_assignees FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY template_assignees_insert_manager       ON public.task_template_assignees FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY template_assignees_delete_manager       ON public.task_template_assignees FOR DELETE TO authenticated USING (is_manager_user());

-- backup_log (v95) — broad authenticated read (Admin Tools pill is
-- informational for everyone); INSERT gated on user_profiles.is_backup_responsible
-- so only Venkat + Nasif can append rows. Log is intentionally append-only:
-- no UPDATE or DELETE policies.
CREATE POLICY backup_log_select_authenticated         ON public.backup_log FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY backup_log_insert_backup_responsible    ON public.backup_log FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE LOWER(email) = LOWER(auth.jwt() ->> 'email')
      AND is_backup_responsible = true
  ));

-- rollout_projects / rollout_sites (v167) — everyone authenticated reads.
-- Sites are UPDATE-able by anyone: the engineers on site are the ones who know
-- a site is finished, so marking done must be frictionless. Adding, importing
-- and deleting stay manager-only so the SOW baseline cannot move by accident.
CREATE POLICY rollout_projects_select_authenticated ON public.rollout_projects FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY rollout_projects_insert_manager       ON public.rollout_projects FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY rollout_projects_update_manager       ON public.rollout_projects FOR UPDATE TO authenticated USING (is_manager_user());
CREATE POLICY rollout_projects_delete_manager       ON public.rollout_projects FOR DELETE TO authenticated USING (is_manager_user());
CREATE POLICY rollout_sites_select_authenticated    ON public.rollout_sites    FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
CREATE POLICY rollout_sites_update_authenticated    ON public.rollout_sites    FOR UPDATE TO authenticated USING (auth.role() = 'authenticated');
-- v177: any signed-in user may ADD a site. Completing a site and toggling MPLS
-- were already open (see the UPDATE policy below), so the person who marks a
-- site done could not record one that turned up mid-rollout. Accountability is
-- the append-only rollout_site_activity_log, whose own INSERT policy binds
-- changed_by to current_employee_name(). Renaming and import stay manager-only
-- in the UI; DELETE stays manager-only here.
CREATE POLICY rollout_sites_insert_authenticated    ON public.rollout_sites    FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY rollout_sites_delete_manager          ON public.rollout_sites    FOR DELETE TO authenticated USING (is_manager_user());

-- rollout_site_activity_log (v171) — append-only. SELECT and INSERT only:
-- with no UPDATE or DELETE policy anywhere, RLS denies both by default, to
-- managers too, so history cannot be rewritten or erased through the API.
-- Unlike the AMC log, INSERT is NOT manager-gated — any engineer can mark a
-- site done, so any engineer must be able to write the matching history.
-- changed_by is bound to current_employee_name() inside the policy, so a
-- caller cannot attribute a change to somebody else.
CREATE POLICY rollout_log_select_authenticated ON public.rollout_site_activity_log FOR SELECT TO authenticated USING (true);
CREATE POLICY rollout_log_insert_authenticated ON public.rollout_site_activity_log FOR INSERT TO authenticated WITH CHECK (changed_by = current_employee_name());

-- ── 9. TRIGGERS ────────────────────────────────────────────────────

CREATE TRIGGER trg_employee_skills_touch
  BEFORE UPDATE ON public.employee_skills
  FOR EACH ROW EXECUTE FUNCTION public._employee_skills_touch_updated_at();

CREATE TRIGGER engagement_employee_edit_perms
  BEFORE UPDATE ON public.engagements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_engagement_employee_edit_perms();

-- v91
CREATE TRIGGER trg_team_members_touch
  BEFORE UPDATE ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public._team_members_touch_updated_at();

-- v93
CREATE TRIGGER trg_tasks_touch
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public._tasks_touch_updated_at();

-- v112: defense-in-depth enforcement of the manager-approval workflow.
-- Rewrites non-manager 'completed' UPDATEs to 'pending_approval'. The UI
-- already does this client-side; the trigger blocks any path that skips
-- the UI (direct API call, recompute tool, future bulk script, etc.).
CREATE TRIGGER trg_tasks_enforce_approval
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks_enforce_approval_flow();

-- v94: same touch function reused for task_templates (both tables just
-- need an updated_at stamp on every UPDATE).
CREATE TRIGGER trg_task_templates_touch
  BEFORE UPDATE ON public.task_templates
  FOR EACH ROW EXECUTE FUNCTION public._tasks_touch_updated_at();

-- ══ v193: PUBLIC HOLIDAYS ════════════════════════════════════════════════
-- A public holiday is not a working day: calcWorkingDays() (leave.js) skips
-- it, so it is never charged as leave. When counts_for_ot is true, work on it
-- is credited as overtime under weekend rules (isOnLeave() in overtime.js).
-- region: 'UAE' | 'KSA' | 'ALL' - KSA does not observe every UAE holiday.
CREATE TABLE public.public_holidays (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  holiday_date date NOT NULL,
  name text NOT NULL,
  region text DEFAULT 'ALL'::text NOT NULL,
  counts_for_ot boolean DEFAULT true NOT NULL,
  created_by text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.public_holidays ADD CONSTRAINT public_holidays_pkey PRIMARY KEY (id);
ALTER TABLE public.public_holidays ADD CONSTRAINT public_holidays_region_chk
  CHECK (region = ANY (ARRAY['UAE'::text, 'KSA'::text, 'ALL'::text]));
ALTER TABLE public.public_holidays ADD CONSTRAINT public_holidays_date_region_key UNIQUE (holiday_date, region);
ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;
CREATE POLICY public_holidays_select_authenticated ON public.public_holidays FOR SELECT TO authenticated USING (true);
CREATE POLICY public_holidays_insert_manager ON public.public_holidays FOR INSERT TO authenticated WITH CHECK (is_manager_user());
CREATE POLICY public_holidays_update_manager ON public.public_holidays FOR UPDATE TO authenticated USING (is_manager_user()) WITH CHECK (is_manager_user());
CREATE POLICY public_holidays_delete_manager ON public.public_holidays FOR DELETE TO authenticated USING (is_manager_user());

-- ══ v199: FULL BACKUP FOR THE BACKUP PERSON ══════════════════════════════
-- backup_read_table() returns one whole table as JSON to a manager or the
-- user flagged is_backup_responsible, for an allow-list of tables. A plain
-- select only returns what RLS lets the caller see, so an employee's backup
-- silently missed manager-only and own-rows-only tables.
CREATE OR REPLACE FUNCTION public.is_backup_user() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (is_backup_responsible OR is_manager) FROM public.user_profiles
                    WHERE LOWER(email) = LOWER(auth.jwt()->>'email') LIMIT 1), FALSE);
$$;
-- backup_read_table(p_table text) RETURNS jsonb - see migration
-- v199_backup_access_and_inventory_models for the body and allow-list.
-- EXECUTE granted to authenticated only (revoked from public, anon).

-- ══ v199: INVENTORY COMPANIES & MODELS ═══════════════════════════════════
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS vendor text;
CREATE TABLE public.inventory_models (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  vendor text NOT NULL,
  model text NOT NULL,
  created_by text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.inventory_models ADD CONSTRAINT inventory_models_pkey PRIMARY KEY (id);
ALTER TABLE public.inventory_models ADD CONSTRAINT inventory_models_vendor_model_key UNIQUE (vendor, model);
ALTER TABLE public.inventory_models ADD CONSTRAINT inventory_models_not_blank
  CHECK (length(btrim(vendor)) > 0 AND length(btrim(model)) > 0);
ALTER TABLE public.inventory_models ENABLE ROW LEVEL SECURITY;
CREATE POLICY inventory_models_select ON public.inventory_models FOR SELECT TO authenticated USING (true);
CREATE POLICY inventory_models_insert ON public.inventory_models FOR INSERT TO authenticated WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY inventory_models_delete_manager ON public.inventory_models FOR DELETE TO authenticated USING (is_manager_user());

-- ══ v201: TEAM LEARNING ══════════════════════════════════════════════════
-- One row per employee, per week (the Friday that ends it), per product.
-- Employees read/write their own rows; managers read/write everyone's.
-- created_by / updated_by / timestamps are stamped by a trigger.
CREATE TABLE public.learning_entries (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  employee text NOT NULL,
  week_date date NOT NULL,
  vendor text NOT NULL,
  technology text NOT NULL,
  product_line_id bigint,
  course_status text,
  course_date date,
  cert_status text,
  cert_date date,
  hands_on_status text,
  update_note text,
  is_blocked boolean DEFAULT false NOT NULL,
  blocker_note text,
  next_steps text,
  due_date date,
  created_by text,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_by text,
  updated_at timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_pkey PRIMARY KEY (id);
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_product_line_id_fkey
  FOREIGN KEY (product_line_id) REFERENCES public.product_lines(id) ON DELETE SET NULL;
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_one_per_week UNIQUE (employee, week_date, vendor, technology);
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_week_is_friday CHECK (extract(isodow from week_date) = 5);
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_not_blank CHECK (length(btrim(vendor)) > 0 AND length(btrim(technology)) > 0);
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_course_chk CHECK (course_status IS NULL OR course_status IN ('not_started','in_progress','completed'));
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_cert_chk CHECK (cert_status IS NULL OR cert_status IN ('not_started','in_progress','completed'));
ALTER TABLE public.learning_entries ADD CONSTRAINT learning_entries_hands_chk CHECK (hands_on_status IS NULL OR hands_on_status IN ('not_started','in_progress','completed'));
CREATE INDEX learning_entries_week_idx ON public.learning_entries (week_date, employee);
-- trigger function public._learning_entries_touch() stamps created_by/updated_by/updated_at - see migration v201_learning_tracker.
ALTER TABLE public.learning_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY learning_entries_select ON public.learning_entries FOR SELECT TO authenticated USING (employee = current_employee_name() OR is_manager_user());
CREATE POLICY learning_entries_insert ON public.learning_entries FOR INSERT TO authenticated WITH CHECK (employee = current_employee_name() OR is_manager_user());
CREATE POLICY learning_entries_update ON public.learning_entries FOR UPDATE TO authenticated USING (employee = current_employee_name() OR is_manager_user()) WITH CHECK (employee = current_employee_name() OR is_manager_user());
CREATE POLICY learning_entries_delete ON public.learning_entries FOR DELETE TO authenticated USING (employee = current_employee_name() OR is_manager_user());

-- == v202: multi-day Comp Off (migration v202_comp_off_multi_day) ===========
ALTER TABLE public.comp_off_requests ADD CONSTRAINT comp_off_requests_range_chk CHECK (end_date IS NULL OR end_date >= request_date);
ALTER TABLE public.comp_off_register ADD CONSTRAINT comp_off_register_request_id_fkey
  FOREIGN KEY (request_id) REFERENCES public.comp_off_requests(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX comp_off_register_request_day_uq ON public.comp_off_register (request_id, date_taken) WHERE request_id IS NOT NULL;
-- function public.approve_comp_off_request(p_id bigint, p_comment text) RETURNS jsonb, SECURITY DEFINER, manager only:
--   locks the request, returns {already_approved:true} if it is already approved, otherwise writes one comp_off_register
--   row per day (days / number of days each, request_id set, ON CONFLICT DO NOTHING) and marks the request approved -
--   all in one transaction. EXECUTE granted to authenticated; the manager check is inside the function.

-- == v202: Team Learning due-date lock + removal approval ===================
-- (migrations v202_learning_due_date_lock, v202_learning_remove_needs_manager)
ALTER TABLE public.learning_entries ADD COLUMN due_date_pending date;                       -- employee's requested new due date
ALTER TABLE public.learning_entries ADD COLUMN remove_requested boolean DEFAULT false NOT NULL; -- employee asked to remove the product
-- trigger learning_entries_due_guard (BEFORE INSERT OR UPDATE, function public._learning_entries_due_guard(), SECURITY DEFINER):
--   non-managers cannot change a due_date once set, and a new week's row cannot carry a different due_date
--   from that product's latest earlier week. Managers are exempt.
DROP POLICY learning_entries_delete ON public.learning_entries;
CREATE POLICY learning_entries_delete ON public.learning_entries FOR DELETE TO authenticated USING (is_manager_user());

-- == v209: due-date lock OFF + people can delete their own week (migration v209_learning_unlock_due_and_delete_week)
-- The due-date guard trigger is DISABLED (not dropped). To bring the lock back, run:
--   ALTER TABLE public.learning_entries ENABLE TRIGGER learning_entries_due_guard;
-- and set LN_DUE_LOCK = true in js/features/learning.js.
ALTER TABLE public.learning_entries DISABLE TRIGGER learning_entries_due_guard;
-- Delete policy widened back out: own rows, or any row for a manager.
DROP POLICY learning_entries_delete ON public.learning_entries;
CREATE POLICY learning_entries_delete ON public.learning_entries FOR DELETE TO authenticated
  USING (employee = current_employee_name() OR is_manager_user());

-- == v211: due-date lock back ON, delete back to manager-only (migration v211_learning_relock_due_and_delete)
ALTER TABLE public.learning_entries ENABLE TRIGGER learning_entries_due_guard;
DROP POLICY learning_entries_delete ON public.learning_entries;
CREATE POLICY learning_entries_delete ON public.learning_entries FOR DELETE TO authenticated USING (is_manager_user());

-- == v217: user_profiles read-only from the app (migration v217_lock_user_profiles)
-- Was FOR ALL to any signed-in account, so anyone could set is_manager on themselves.
-- People are managed in the Supabase dashboard (bypasses RLS).
DROP POLICY IF EXISTS user_profiles_authed ON public.user_profiles;
CREATE POLICY user_profiles_select_team ON public.user_profiles
  FOR SELECT TO authenticated USING ((SELECT public.current_employee_name()) IS NOT NULL);
REVOKE ALL ON public.user_profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.user_profiles FROM authenticated;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS is_lab_admin boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.is_lab_admin_user() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (is_lab_admin OR is_manager) FROM public.user_profiles
                    WHERE LOWER(email) = LOWER(auth.jwt()->>'email') LIMIT 1), FALSE);
$$;
REVOKE ALL ON FUNCTION public.is_lab_admin_user() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_lab_admin_user() TO authenticated;

-- == v217: LAB MAP (migration v217_lab_devices). Rows are NOT in the repo (it is public).
CREATE OR REPLACE FUNCTION public.lab_links_ok(j jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(j) <> 'array' THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(j) e
    WHERE jsonb_typeof(e) <> 'object'
       OR coalesce(btrim(e->>'label'),'') = '' OR length(e->>'label') > 60
       OR coalesce(e->>'url','') !~* '^https?://[^[:space:]/@]+(/[^[:space:]]*)?$') END;
$$;
CREATE TABLE public.lab_devices (
  id           bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name         text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  role         text CHECK (length(role) <= 120),
  ip           inet CHECK (family(ip) = 4 AND masklen(ip) = 32 AND
                 (ip << '10.0.0.0/8' OR ip << '172.16.0.0/12' OR ip << '192.168.0.0/16')),
  x            integer NOT NULL DEFAULT 20 CHECK (x BETWEEN 0 AND 4000),
  y            integer NOT NULL DEFAULT 60 CHECK (y BETWEEN 0 AND 4000),
  device_group text NOT NULL DEFAULT 'Other' CHECK (length(btrim(device_group)) BETWEEN 1 AND 40),
  protocols    text[] NOT NULL DEFAULT '{}' CHECK (protocols <@ ARRAY['rdp','ssh','https','http']),
  web_url      text CHECK (web_url ~* '^https?://[^[:space:]/@]+(/[^[:space:]]*)?$'),
  extra_links  jsonb NOT NULL DEFAULT '[]' CHECK (public.lab_links_ok(extra_links)),
  ssh_user     text CHECK (ssh_user ~ '^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$'),
  ssh_options  text CHECK (string_to_array(ssh_options,' ') <@ ARRAY[
                 '-oKexAlgorithms=+diffie-hellman-group1-sha1','-oHostKeyAlgorithms=+ssh-rsa',
                 '-oCiphers=+aes128-cbc','-oMACs=+hmac-sha1']),
  rdp_user     text CHECK (rdp_user ~ '^[A-Za-z0-9._@\\-]{1,100}$'),
  notes        text CHECK (length(notes) <= 1000),
  connects_to  bigint[] NOT NULL DEFAULT '{}',
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   text,
  CONSTRAINT lab_devices_action_needs_ip CHECK (ip IS NOT NULL OR NOT (protocols && ARRAY['rdp','ssh']))
);
ALTER TABLE public.lab_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lab_devices FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lab_devices TO authenticated;
CREATE POLICY lab_devices_select_team ON public.lab_devices FOR SELECT TO authenticated
  USING ((SELECT public.current_employee_name()) IS NOT NULL);
CREATE POLICY lab_devices_insert_admin ON public.lab_devices FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_lab_admin_user()));
CREATE POLICY lab_devices_update_admin ON public.lab_devices FOR UPDATE TO authenticated
  USING ((SELECT public.is_lab_admin_user())) WITH CHECK ((SELECT public.is_lab_admin_user()));
CREATE POLICY lab_devices_delete_admin ON public.lab_devices FOR DELETE TO authenticated
  USING ((SELECT public.is_lab_admin_user()));
CREATE OR REPLACE FUNCTION public.lab_devices_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := coalesce(public.current_employee_name(), NEW.updated_by);
  RETURN NEW;
END $$;
CREATE TRIGGER lab_devices_stamp BEFORE INSERT OR UPDATE ON public.lab_devices
  FOR EACH ROW EXECUTE FUNCTION public.lab_devices_stamp();
CREATE OR REPLACE FUNCTION public.lab_devices_unlink() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.lab_devices SET connects_to = array_remove(connects_to, OLD.id) WHERE OLD.id = ANY(connects_to);
  RETURN NULL;
END $$;
CREATE TRIGGER lab_devices_unlink AFTER DELETE ON public.lab_devices
  FOR EACH ROW EXECUTE FUNCTION public.lab_devices_unlink();
-- backup_read_table() allow-list: 'lab_devices' added.

-- == v218: Lab Map icon per device (migration v218_lab_device_icon). NULL = chosen from name/role.
ALTER TABLE public.lab_devices ADD COLUMN icon text CHECK (icon IN ('pc','router','switch','firewall','lb','cloud','globe','web','server','windows','monitoring','controller','hypervisor','storage','device'));

-- == v219: Lab Map sites, VLANs, ports, interfaces (migrations v219_lab_sites_vlans_ports, v219_lab_interfaces)
CREATE OR REPLACE FUNCTION public.lab_rows_ok(j jsonb, keys text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(j) <> 'array' OR jsonb_array_length(j) > 100 THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(j) e
    WHERE jsonb_typeof(e) <> 'object' OR coalesce(btrim(e->>(keys[1])),'') = ''
       OR EXISTS (SELECT 1 FROM jsonb_each(e) kv WHERE kv.key <> ALL(keys)
                  OR jsonb_typeof(kv.value) <> 'string' OR length(kv.value #>> '{}') > 200)) END;
$$;
CREATE OR REPLACE FUNCTION public.lab_vlans_ok(j jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(j) <> 'array' OR jsonb_array_length(j) > 50 THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(j) e
    WHERE CASE WHEN jsonb_typeof(e) <> 'number' THEN true
               ELSE (e #>> '{}')::numeric NOT BETWEEN 1 AND 4094 OR (e #>> '{}')::numeric % 1 <> 0 END) END;
$$;
CREATE OR REPLACE FUNCTION public.lab_link_info_ok(j jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(j) <> 'object' THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_each(j) l
    WHERE l.key !~ '^[0-9]{1,18}$' OR jsonb_typeof(l.value) <> 'object'
       OR length(coalesce(l.value->>'from','')) > 20 OR length(coalesce(l.value->>'to','')) > 20
       OR length(coalesce(l.value->>'from_ip','')) > 24 OR length(coalesce(l.value->>'to_ip','')) > 24
       OR coalesce(jsonb_typeof(l.value->'virtual'),'boolean') <> 'boolean'
       OR coalesce(jsonb_typeof(l.value->'mgmt'),'boolean') <> 'boolean'
       OR (l.value ? 'vlan' AND NOT public.lab_vlans_ok(jsonb_build_array(l.value->'vlan')))) END;
$$;
ALTER TABLE public.lab_devices
  ADD COLUMN site       text CHECK (length(btrim(site)) BETWEEN 1 AND 40),
  ADD COLUMN vlans      jsonb NOT NULL DEFAULT '[]' CHECK (public.lab_vlans_ok(vlans)),
  ADD COLUMN runs_on    bigint CHECK (runs_on <> id),   -- no FK: restore order
  ADD COLUMN link_info  jsonb NOT NULL DEFAULT '{}' CHECK (public.lab_link_info_ok(link_info)),
  ADD COLUMN vlan_table jsonb NOT NULL DEFAULT '[]' CHECK (public.lab_rows_ok(vlan_table, ARRAY['id','name','purpose'])),
  ADD COLUMN port_table jsonb NOT NULL DEFAULT '[]' CHECK (public.lab_rows_ok(port_table, ARRAY['port','vlan','to'])),
  ADD COLUMN lan_ip     text CHECK (length(lan_ip) <= 40);
CREATE OR REPLACE FUNCTION public.lab_devices_unlink() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.lab_devices
     SET connects_to = array_remove(connects_to, OLD.id),
         link_info   = link_info - OLD.id::text,
         runs_on     = CASE WHEN runs_on = OLD.id THEN NULL ELSE runs_on END
   WHERE OLD.id = ANY(connects_to) OR link_info ? OLD.id::text OR runs_on = OLD.id;
  RETURN NULL;
END $$;
ALTER TABLE public.lab_devices DROP CONSTRAINT lab_devices_icon_check;
ALTER TABLE public.lab_devices ADD CONSTRAINT lab_devices_icon_check CHECK (icon IN ('pc','router','sdwan','switch','firewall','lb','cloud','globe','web','server','windows','monitoring','controller','hypervisor','storage','device'));

-- == v221: Lab Map flows (migration v221_lab_flows). Rows are NOT in the repo.
CREATE OR REPLACE FUNCTION public.lab_paths_ok(j jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(j) <> 'array' OR jsonb_array_length(j) NOT BETWEEN 1 AND 12 THEN false ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(j) p
    WHERE CASE WHEN jsonb_typeof(p) <> 'array' THEN true
               ELSE jsonb_array_length(p) NOT BETWEEN 2 AND 40 OR EXISTS (
                 SELECT 1 FROM jsonb_array_elements(p) n
                 WHERE CASE WHEN jsonb_typeof(n) <> 'number' THEN true ELSE (n #>> '{}') !~ '^[0-9]{1,15}$' END) END) END;
$$;
CREATE TABLE public.lab_flows (
  id          bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name        text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  description text CHECK (length(description) <= 240),
  paths       jsonb NOT NULL CHECK (public.lab_paths_ok(paths)),
  prefer_mgmt boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
ALTER TABLE public.lab_flows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lab_flows FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lab_flows TO authenticated;
CREATE POLICY lab_flows_select_team ON public.lab_flows FOR SELECT TO authenticated
  USING ((SELECT public.current_employee_name()) IS NOT NULL);
CREATE POLICY lab_flows_insert_admin ON public.lab_flows FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_lab_admin_user()));
CREATE POLICY lab_flows_update_admin ON public.lab_flows FOR UPDATE TO authenticated
  USING ((SELECT public.is_lab_admin_user())) WITH CHECK ((SELECT public.is_lab_admin_user()));
CREATE POLICY lab_flows_delete_admin ON public.lab_flows FOR DELETE TO authenticated
  USING ((SELECT public.is_lab_admin_user()));
CREATE TRIGGER lab_flows_stamp BEFORE INSERT OR UPDATE ON public.lab_flows
  FOR EACH ROW EXECUTE FUNCTION public.lab_devices_stamp();
-- backup_read_table() allow-list: 'lab_flows' added.

-- == v223: several lab maps (migration v223_lab_multiple_maps)
ALTER TABLE public.lab_devices ADD COLUMN map text NOT NULL DEFAULT 'NetSec Lab Setup' CHECK (length(btrim(map)) BETWEEN 1 AND 60);
ALTER TABLE public.lab_devices DROP CONSTRAINT lab_devices_name_key;
ALTER TABLE public.lab_devices ADD CONSTRAINT lab_devices_map_name_key UNIQUE (map, name);
ALTER TABLE public.lab_flows ADD COLUMN map text NOT NULL DEFAULT 'NetSec Lab Setup' CHECK (length(btrim(map)) BETWEEN 1 AND 60);
ALTER TABLE public.lab_flows DROP CONSTRAINT lab_flows_name_key;
ALTER TABLE public.lab_flows ADD CONSTRAINT lab_flows_map_name_key UNIQUE (map, name);

COMMIT;

-- End of schema. Apply the data dump next (netsec-backup-<DATE>.sql).

-- == 2026-12-08: team-only access (migration lock_down_public_tables_to_team) ==
-- Leftover repair tables: RLS on, no API access.
ALTER TABLE public._cleanup_v109_backup          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public._v176_landmark_date_repair    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public._v176_landmark_dupes_removed  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._cleanup_v109_backup, public._v176_landmark_date_repair, public._v176_landmark_dupes_removed FROM anon, authenticated;

-- Every other public table carries this restrictive policy, so a signed-in
-- account that is not in user_profiles gets nothing. Add it to NEW tables too:
--   CREATE POLICY netsec_team_only ON public.<table> AS RESTRICTIVE FOR ALL TO authenticated
--     USING ((SELECT public.current_employee_name()) IS NOT NULL)
--     WITH CHECK ((SELECT public.current_employee_name()) IS NOT NULL);
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND c.relname NOT LIKE '\_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS netsec_team_only ON public.%I', t);
    EXECUTE format('CREATE POLICY netsec_team_only ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.current_employee_name()) IS NOT NULL) WITH CHECK ((SELECT public.current_employee_name()) IS NOT NULL)', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS netsec_team_only_certificates ON storage.objects;
CREATE POLICY netsec_team_only_certificates ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'certificates' OR (SELECT public.current_employee_name()) IS NOT NULL)
  WITH CHECK (bucket_id <> 'certificates' OR (SELECT public.current_employee_name()) IS NOT NULL);

ALTER FUNCTION public.current_employee_name()                  SET search_path = public, pg_temp;
ALTER FUNCTION public.is_manager_user()                        SET search_path = public, pg_temp;
ALTER FUNCTION public.enforce_engagement_employee_edit_perms() SET search_path = public, pg_temp;
ALTER FUNCTION public.tasks_enforce_approval_flow()            SET search_path = public, pg_temp;
ALTER FUNCTION public._employee_skills_touch_updated_at()      SET search_path = public, pg_temp;
ALTER FUNCTION public._team_members_touch_updated_at()         SET search_path = public, pg_temp;
ALTER FUNCTION public._tasks_touch_updated_at()                SET search_path = public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.enforce_engagement_employee_edit_perms(), public.tasks_enforce_approval_flow(),
  public._learning_entries_touch(), public._learning_entries_due_guard() FROM public, anon, authenticated;
