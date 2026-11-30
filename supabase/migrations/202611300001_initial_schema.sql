-- CredVance Supabase schema: application data, wallet, state persistence and private document storage.
create extension if not exists pgcrypto;

create table if not exists public.platform_settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create table if not exists public.invite_links (
  code text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Server-only records. The browser publishable key cannot read these tables.
create table if not exists public.cv_wallet_profiles (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.cv_wallet_transactions (id text primary key, owner_application_id text not null, data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create index if not exists cv_wallet_transactions_owner_created_idx on public.cv_wallet_transactions(owner_application_id, created_at desc);
create table if not exists public.cv_withdrawal_requests (id text primary key, owner_application_id text not null, data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create index if not exists cv_withdrawal_requests_owner_created_idx on public.cv_withdrawal_requests(owner_application_id, created_at desc);
create table if not exists public.cv_referral_codes (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.cv_referral_attributions (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.cv_referral_identity_claims (id text primary key, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.cv_system_state (id text primary key, snapshot jsonb, updated_at timestamptz not null default now());
create table if not exists public.cv_system_locks (id text primary key, token text not null default '', expires_at_ms bigint not null default 0, updated_at timestamptz not null default now());

-- Private bucket; server-side service key performs signed upload/download operations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-documents', 'client-documents', false, 104857600, null)
on conflict (id) do update set public = false, file_size_limit = 104857600;

alter table public.platform_settings enable row level security;
alter table public.invite_links enable row level security;
grant select on public.platform_settings to anon, authenticated;
grant insert, update, delete on public.platform_settings to authenticated;
grant select on public.invite_links to anon, authenticated;
grant insert, update, delete on public.invite_links to authenticated;
create policy "public can read platform settings" on public.platform_settings for select to anon, authenticated using (true);
create or replace function public.cv_is_admin()
returns boolean language sql stable security definer set search_path=public,auth as $$
  select exists (select 1 from auth.users u where u.id = auth.uid()
    and lower(coalesce(u.email,'')) = 'wesleycorreacdm2023@gmail.com'
    and u.email_confirmed_at is not null);
$$;
revoke all on function public.cv_is_admin() from public, anon;
grant execute on function public.cv_is_admin() to anon, authenticated;
create policy "only designated admin can write platform settings" on public.platform_settings for all to authenticated
  using (public.cv_is_admin()) with check (public.cv_is_admin());
create policy "public can read active invite links" on public.invite_links for select to anon, authenticated using (coalesce((data->>'active')::boolean,false) = true or public.cv_is_admin());
create policy "only designated admin can manage invite links" on public.invite_links for all to authenticated
  using (public.cv_is_admin()) with check (public.cv_is_admin());

do $$ declare t text; begin
  foreach t in array array['cv_wallet_profiles','cv_wallet_transactions','cv_withdrawal_requests','cv_referral_codes','cv_referral_attributions','cv_referral_identity_claims','cv_system_state','cv_system_locks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

create or replace function public.cv_acquire_state_lock(p_token text, p_ttl_ms bigint default 120000)
returns boolean language plpgsql security definer set search_path=public as $$
declare current_exp bigint;
begin
  insert into public.cv_system_locks(id, token, expires_at_ms) values ('credvance-main-store', '', 0) on conflict (id) do nothing;
  select expires_at_ms into current_exp from public.cv_system_locks where id='credvance-main-store' for update;
  if current_exp > (extract(epoch from clock_timestamp()) * 1000)::bigint then return false; end if;
  update public.cv_system_locks set token=p_token, expires_at_ms=(extract(epoch from clock_timestamp()) * 1000)::bigint + p_ttl_ms, updated_at=now() where id='credvance-main-store';
  return true;
end $$;
create or replace function public.cv_release_state_lock(p_token text)
returns void language sql security definer set search_path=public as $$
  update public.cv_system_locks set token='', expires_at_ms=0, updated_at=now() where id='credvance-main-store' and token=p_token;
$$;

create or replace function public.cv_credit_loan(p_application_id text, p_amount numeric)
returns void language plpgsql security definer set search_path=public as $$
declare p jsonb; txid text; inserted_id text;
begin
  if p_amount <= 0 then return; end if;
  txid := 'loan_' || p_application_id;
  insert into public.cv_wallet_transactions(id,owner_application_id,data,created_at) values(txid,p_application_id,
    jsonb_build_object('ownerApplicationId',p_application_id,'type','LOAN_CREDIT','amount',p_amount,'description','Empréstimo liberado e transferido para a conta Pix cadastrada (registro informativo)','status','PAID_OUT','createdAt',now()),now())
  on conflict(id) do nothing returning id into inserted_id;
  if inserted_id is null then return; end if;
  insert into public.cv_wallet_profiles(id,data,updated_at) values(p_application_id,'{}'::jsonb,now()) on conflict(id) do nothing;
  select data into p from public.cv_wallet_profiles where id=p_application_id for update;
  update public.cv_wallet_profiles set data=coalesce(p,'{}'::jsonb)||jsonb_build_object('applicationId',p_application_id,'totalLoanCredits',round(coalesce((p->>'totalLoanCredits')::numeric,0)+p_amount,2),'updatedAt',now()),updated_at=now() where id=p_application_id;
end $$;

create or replace function public.cv_request_withdrawal(p_application_id text, p_amount numeric, p_pix_key text, p_pix_key_type text)
returns text language plpgsql security definer set search_path=public as $$
declare p jsonb; bal numeric; wid text; now_iso timestamptz := now();
begin
  select data into p from public.cv_wallet_profiles where id=p_application_id for update;
  if p is null then raise exception 'INSUFFICIENT_BALANCE'; end if;
  bal := coalesce((p->>'availableBalance')::numeric,0);
  if p_amount > bal then raise exception 'INSUFFICIENT_BALANCE'; end if;
  wid := gen_random_uuid()::text;
  update public.cv_wallet_profiles set data=p || jsonb_build_object('availableBalance',round(bal-p_amount,2),'updatedAt',now_iso), updated_at=now_iso where id=p_application_id;
  insert into public.cv_withdrawal_requests(id,owner_application_id,data,created_at) values(wid,p_application_id,jsonb_build_object('ownerApplicationId',p_application_id,'amount',p_amount,'pixKey',p_pix_key,'pixKeyType',p_pix_key_type,'status','PENDING','createdAt',now_iso,'updatedAt',now_iso),now_iso);
  insert into public.cv_wallet_transactions(id,owner_application_id,data,created_at) values('withdrawal_'||wid,p_application_id,jsonb_build_object('ownerApplicationId',p_application_id,'type','WITHDRAWAL_REQUEST','amount',-p_amount,'description','Solicitação de saque Pix','status','PENDING','createdAt',now_iso,'withdrawalId',wid),now_iso);
  return wid;
end $$;

create or replace function public.cv_update_withdrawal(p_withdrawal_id text, p_status text, p_admin_name text)
returns void language plpgsql security definer set search_path=public as $$
declare w jsonb; profile jsonb; owner_id text; amt numeric; now_iso timestamptz := now();
begin
  select data, owner_application_id into w, owner_id from public.cv_withdrawal_requests where id=p_withdrawal_id for update;
  if w is null then raise exception 'NOT_FOUND'; end if;
  if w->>'status' <> 'PENDING' then raise exception 'ALREADY_PROCESSED'; end if;
  amt := coalesce((w->>'amount')::numeric,0);
  if p_status='REJECTED' then
    select data into profile from public.cv_wallet_profiles where id=owner_id for update;
    profile := coalesce(profile,'{}'::jsonb);
    insert into public.cv_wallet_profiles(id,data,updated_at) values(owner_id,profile || jsonb_build_object('applicationId',owner_id,'availableBalance',round(coalesce((profile->>'availableBalance')::numeric,0)+amt,2),'updatedAt',now_iso),now_iso)
    on conflict(id) do update set data=excluded.data,updated_at=now_iso;
    insert into public.cv_wallet_transactions(id,owner_application_id,data,created_at) values('withdrawal_refund_'||p_withdrawal_id,owner_id,jsonb_build_object('ownerApplicationId',owner_id,'type','WITHDRAWAL_REFUND','amount',amt,'description','Estorno de saque rejeitado','status','AVAILABLE','createdAt',now_iso),now_iso) on conflict(id) do nothing;
  elsif p_status <> 'PAID' then raise exception 'INVALID_STATUS'; end if;
  update public.cv_withdrawal_requests set data=w || jsonb_build_object('status',p_status,'processedBy',p_admin_name,'updatedAt',now_iso) where id=p_withdrawal_id;
  update public.cv_wallet_transactions set data=data || jsonb_build_object('status',p_status,'processedBy',p_admin_name,'updatedAt',now_iso) where id='withdrawal_'||p_withdrawal_id;
end $$;

create or replace function public.cv_complete_referral(p_referred_application_id text, p_referred_cpf text)
returns void language plpgsql security definer set search_path=public as $$
declare a jsonb; owner_id text; p jsonb; own_cpf text; cnt integer; reward boolean; now_iso timestamptz:=now();
begin
  select data into a from public.cv_referral_attributions where id=p_referred_application_id for update;
  if a is null or a->>'status'='COMPLETED' then return; end if;
  owner_id := a->>'referrerApplicationId';
  if owner_id is null or owner_id=p_referred_application_id then return; end if;
  insert into public.cv_wallet_profiles(id,data,updated_at) values(owner_id,'{}'::jsonb,now()) on conflict(id) do nothing;
  select data into p from public.cv_wallet_profiles where id=owner_id for update;
  p:=coalesce(p,'{}'::jsonb); own_cpf:=coalesce(p->>'cpfDigits','');
  if own_cpf<>'' and p_referred_cpf<>'' and own_cpf=p_referred_cpf then
    update public.cv_referral_attributions set data=a||jsonb_build_object('status','REJECTED_SELF_REFERRAL','completedAt',now_iso),updated_at=now_iso where id=p_referred_application_id; return;
  end if;
  cnt:=coalesce((p->>'referralCount')::integer,0)+1; reward:=cnt>=20 and coalesce((p->>'rewardIssued')::boolean,false)=false;
  insert into public.cv_wallet_profiles(id,data,updated_at) values(owner_id,p||jsonb_build_object('applicationId',owner_id,'referralCount',cnt,'availableBalance',round(coalesce((p->>'availableBalance')::numeric,0)+case when reward then 200 else 0 end,2),'totalReferralRewards',round(coalesce((p->>'totalReferralRewards')::numeric,0)+case when reward then 200 else 0 end,2),'rewardIssued',reward or coalesce((p->>'rewardIssued')::boolean,false),'updatedAt',now_iso),now_iso)
  on conflict(id) do update set data=excluded.data,updated_at=now_iso;
  update public.cv_referral_attributions set data=a||jsonb_build_object('status','COMPLETED','completedAt',now_iso),updated_at=now_iso where id=p_referred_application_id;
  insert into public.cv_wallet_transactions(id,owner_application_id,data,created_at) values('referral_'||p_referred_application_id,owner_id,jsonb_build_object('ownerApplicationId',owner_id,'type','REFERRAL_PROGRESS','amount',0,'description',format('Indicação concluída (%s/20)',cnt),'status','COMPLETED','createdAt',now_iso,'referredApplicationId',p_referred_application_id),now_iso) on conflict(id) do nothing;
  if reward then insert into public.cv_wallet_transactions(id,owner_application_id,data,created_at) values('referral_reward_'||owner_id,owner_id,jsonb_build_object('ownerApplicationId',owner_id,'type','REFERRAL_REWARD','amount',200,'description','Recompensa por completar 20 indicações','status','AVAILABLE','createdAt',now_iso),now_iso) on conflict(id) do nothing; end if;
end $$;

revoke all on function public.cv_acquire_state_lock(text,bigint) from public, anon, authenticated;
revoke all on function public.cv_release_state_lock(text) from public, anon, authenticated;
revoke all on function public.cv_credit_loan(text,numeric) from public, anon, authenticated;
revoke all on function public.cv_request_withdrawal(text,numeric,text,text) from public, anon, authenticated;
revoke all on function public.cv_update_withdrawal(text,text,text) from public, anon, authenticated;
revoke all on function public.cv_complete_referral(text,text) from public, anon, authenticated;
grant execute on function public.cv_acquire_state_lock(text,bigint) to service_role;
grant execute on function public.cv_release_state_lock(text) to service_role;
grant execute on function public.cv_credit_loan(text,numeric) to service_role;
grant execute on function public.cv_request_withdrawal(text,numeric,text,text) to service_role;
grant execute on function public.cv_update_withdrawal(text,text,text) to service_role;
grant execute on function public.cv_complete_referral(text,text) to service_role;

-- Enable Supabase Realtime updates for the public settings listener.
do $$ begin
  alter publication supabase_realtime add table public.platform_settings;
exception when duplicate_object then null; when undefined_object then null;
end $$;
