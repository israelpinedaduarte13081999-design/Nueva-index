-- Pegar en Supabase → SQL Editor → Run
-- Trial de 14 días y suscripción Square en perfiles.

alter table public.perfiles add column if not exists plan text not null default '';
alter table public.perfiles add column if not exists subscription_status text not null default '';
alter table public.perfiles add column if not exists trial_started_at timestamptz;
alter table public.perfiles add column if not exists trial_ends_at timestamptz;
alter table public.perfiles add column if not exists square_customer_id text not null default '';
alter table public.perfiles add column if not exists square_subscription_id text not null default '';
alter table public.perfiles add column if not exists ai_trial_uses integer not null default 0;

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
  end
where true;
