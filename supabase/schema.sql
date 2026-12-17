-- Run in Supabase SQL Editor. Review the RLS policies before production launch.
create extension if not exists pgcrypto;
create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null default '', phone text not null default '',
 role text not null default 'member' check (role in ('member','admin')),
 membership_status text not null default 'inactive' check (membership_status in ('inactive','active','suspended')),
 created_at timestamptz not null default now()
);
create table if not exists public.wallets (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 available_balance numeric(12,2) not null default 0 check (available_balance >= 0),
 pending_balance numeric(12,2) not null default 0 check (pending_balance >= 0),
 updated_at timestamptz not null default now()
);
create table if not exists public.tasks (
 id uuid primary key default gen_random_uuid(), title text not null, category text not null default 'General',
 description text not null, reward numeric(12,2) not null check (reward > 0), minutes integer not null default 5,
 active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.payments (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
 amount numeric(12,2) not null check (amount > 0), mpesa_reference text not null unique,
 sender_phone text not null, status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references public.profiles(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.task_submissions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
 task_id uuid not null references public.tasks(id), status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references public.profiles(id), reviewed_at timestamptz, created_at timestamptz not null default now(),
 unique(user_id, task_id)
);
create table if not exists public.withdrawal_requests (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
 amount numeric(12,2) not null check (amount > 0), mpesa_phone text not null,
 status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
 reviewed_by uuid references public.profiles(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.wallet_ledger (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
 amount numeric(12,2) not null, entry_type text not null check(entry_type in ('task_reward','withdrawal','adjustment')),
 reference_id uuid, note text, created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.profiles(id,full_name,phone) values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''),coalesce(new.raw_user_meta_data->>'phone',''));
 insert into public.wallets(user_id) values(new.id);
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='admin'); $$;

alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.tasks enable row level security;
alter table public.payments enable row level security;
alter table public.task_submissions enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.wallet_ledger enable row level security;

create policy "profile read own or admin" on public.profiles for select using(id=auth.uid() or public.is_admin());
create policy "wallet read own or admin" on public.wallets for select using(user_id=auth.uid() or public.is_admin());
create policy "active tasks visible" on public.tasks for select using(active=true or public.is_admin());
create policy "admin manages tasks" on public.tasks for all using(public.is_admin()) with check(public.is_admin());
create policy "member submits own payment" on public.payments for insert with check(user_id=auth.uid() and status='pending');
create policy "member reads own payments" on public.payments for select using(user_id=auth.uid() or public.is_admin());
create policy "member creates own task submission" on public.task_submissions for insert with check(user_id=auth.uid() and status='pending' and exists(select 1 from profiles where id=auth.uid() and membership_status='active'));
create policy "member reads own submissions" on public.task_submissions for select using(user_id=auth.uid() or public.is_admin());
create policy "member creates own withdrawal" on public.withdrawal_requests for insert with check(user_id=auth.uid() and status='pending' and exists(select 1 from profiles where id=auth.uid() and membership_status='active'));
create policy "member reads own withdrawals" on public.withdrawal_requests for select using(user_id=auth.uid() or public.is_admin());
create policy "member reads own ledger" on public.wallet_ledger for select using(user_id=auth.uid() or public.is_admin());

-- Only the trusted Netlify function (service role) invokes this after checking the caller is an admin.
create or replace function public.admin_review_request(p_actor uuid,p_kind text,p_id uuid,p_decision text)
returns void language plpgsql security definer set search_path=public as $$
declare v_user uuid; v_amount numeric(12,2); v_status text;
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') then raise exception 'Forbidden'; end if;
 if p_decision not in ('approve','reject') then raise exception 'Invalid decision'; end if;
 if p_kind='payment' then
   select user_id,status into v_user,v_status from payments where id=p_id for update;
   if not found or v_status<>'pending' then raise exception 'Payment is not pending'; end if;
   update payments set status=case when p_decision='approve' then 'approved' else 'rejected' end, reviewed_by=p_actor, reviewed_at=now() where id=p_id;
   if p_decision='approve' then update profiles set membership_status='active' where id=v_user; end if;
 elsif p_kind='submission' then
   select s.user_id,t.reward,s.status into v_user,v_amount,v_status from task_submissions s join tasks t on t.id=s.task_id where s.id=p_id for update of s;
   if not found or v_status<>'pending' then raise exception 'Submission is not pending'; end if;
   update task_submissions set status=case when p_decision='approve' then 'approved' else 'rejected' end, reviewed_by=p_actor, reviewed_at=now() where id=p_id;
   if p_decision='approve' then
     update wallets set available_balance=available_balance+v_amount, updated_at=now() where user_id=v_user;
     insert into wallet_ledger(user_id,amount,entry_type,reference_id,note) values(v_user,v_amount,'task_reward',p_id,'Approved task reward');
   end if;
 elsif p_kind='withdrawal' then
   select user_id,amount,status into v_user,v_amount,v_status from withdrawal_requests where id=p_id for update;
   if not found or v_status<>'pending' then raise exception 'Withdrawal is not pending'; end if;
   if p_decision='approve' then
     update wallets set available_balance=available_balance-v_amount, updated_at=now() where user_id=v_user and available_balance>=v_amount;
     if not found then raise exception 'Insufficient wallet balance'; end if;
     insert into wallet_ledger(user_id,amount,entry_type,reference_id,note) values(v_user,-v_amount,'withdrawal',p_id,'Withdrawal approved; payout must be sent manually');
   end if;
   update withdrawal_requests set status=case when p_decision='approve' then 'approved' else 'rejected' end, reviewed_by=p_actor, reviewed_at=now() where id=p_id;
 else raise exception 'Unknown request type'; end if;
end; $$;
revoke all on function public.admin_review_request(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function public.admin_review_request(uuid,text,uuid,text) to service_role;

-- Optional starter tasks. Change these before opening the platform to members.
insert into public.tasks(title,category,description,reward,minutes) values
('Complete a sample survey','Survey','Answer the questions provided by the task owner. Submit only truthful responses.',45,5),
('Verify public business details','Research','Check a small set of publicly available business details and submit the requested information.',55,7),
('Write a service feedback note','Review','Read the task brief and provide clear, constructive feedback.',70,8)
on conflict do nothing;

-- Record payout completion only after the administrator has actually sent and verified the M-Pesa transfer.
create or replace function public.admin_mark_withdrawal_paid(p_actor uuid,p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from profiles where id=p_actor and role='admin') then raise exception 'Forbidden'; end if;
 update withdrawal_requests set status='paid', reviewed_by=p_actor, reviewed_at=now()
 where id=p_id and status='approved';
 if not found then raise exception 'Only approved withdrawals can be marked paid'; end if;
end; $$;
revoke all on function public.admin_mark_withdrawal_paid(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_mark_withdrawal_paid(uuid,uuid) to service_role;
