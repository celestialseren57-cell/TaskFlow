-- Run this migration in Supabase SQL Editor after deploying the updated TaskFlow code.
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('pending','approved','rejected','failed'));
alter table public.payments add column if not exists merchant_request_id text;
alter table public.payments add column if not exists checkout_request_id text unique;
alter table public.payments add column if not exists result_code integer;
alter table public.payments add column if not exists result_desc text;
create index if not exists payments_checkout_request_id_idx on public.payments(checkout_request_id);
