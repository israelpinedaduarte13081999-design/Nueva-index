-- Pegar en Supabase → SQL Editor → Run
-- Columnas de public.perfiles usadas por planes, trial de 14 días, Square e IA.

alter table public.perfiles add column if not exists nombre text not null default '';
alter table public.perfiles add column if not exists nombre_empresa text not null default '';
alter table public.perfiles add column if not exists plan_seleccionado text not null default '';
alter table public.perfiles add column if not exists plan text not null default '';
alter table public.perfiles add column if not exists trial_inicio timestamptz;
alter table public.perfiles add column if not exists fecha_fin_prueba timestamptz;
alter table public.perfiles add column if not exists trial_started_at timestamptz;
alter table public.perfiles add column if not exists trial_ends_at timestamptz;
alter table public.perfiles add column if not exists subscription_status text not null default '';
alter table public.perfiles add column if not exists pago_cliente_id text not null default '';
alter table public.perfiles add column if not exists requiere_pago boolean not null default false;
alter table public.perfiles add column if not exists square_customer_id text not null default '';
alter table public.perfiles add column if not exists square_subscription_id text not null default '';
alter table public.perfiles add column if not exists is_admin boolean not null default false;
alter table public.perfiles add column if not exists ai_trial_uses integer not null default 0;
alter table public.perfiles add column if not exists ai_pdf_extractions_count integer not null default 0;
alter table public.perfiles add column if not exists created_at timestamptz not null default now();
alter table public.perfiles add column if not exists updated_at timestamptz not null default now();

-- Cuentas que ya tenían la prueba vieja: copiar fechas y plan.
update public.perfiles
set
  plan = case
    when lower(trim(coalesce(plan, ''))) in ('basic', 'professional', 'premium', 'owner') then lower(trim(plan))
    when lower(trim(coalesce(plan_seleccionado, ''))) in ('basico', 'basic') then 'basic'
    when lower(trim(coalesce(plan_seleccionado, ''))) in ('profesional', 'professional', 'pro') then 'professional'
    when lower(trim(coalesce(plan_seleccionado, ''))) = 'premium' then 'premium'
    else coalesce(plan, '')
  end,
  trial_started_at = coalesce(trial_started_at, trial_inicio),
  trial_ends_at = coalesce(trial_ends_at, fecha_fin_prueba),
  subscription_status = case
    when coalesce(subscription_status, '') <> '' then subscription_status
    when coalesce(pago_cliente_id, '') <> '' and lower(pago_cliente_id) not in ('simulado', 'simulated', 'test', 'pending', 'none', 'null') then 'active'
    when coalesce(trial_ends_at, fecha_fin_prueba) > now() then 'trialing'
    else subscription_status
  end,
  requiere_pago = coalesce(requiere_pago, false),
  ai_trial_uses = coalesce(ai_trial_uses, 0)
where true;

-- Refrescar la caché de esquema de PostgREST / Supabase.
notify pgrst, 'reload schema';

-- Comprobar que las columnas ya existen.
select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'perfiles'
order by ordinal_position;
