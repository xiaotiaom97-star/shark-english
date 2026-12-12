-- Run in the Supabase SQL Editor before publishing the dashboard changes.
-- Traffic is collected from this deployment onward. No IP address is stored.
begin;

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  visitor_id uuid not null,
  user_id uuid,
  page_key text not null check (page_key in ('home', 'account', 'classroom')),
  visited_at timestamptz not null default now()
);
create index if not exists site_visits_visited_at_idx on public.site_visits (visited_at);
create index if not exists site_visits_visitor_day_idx on public.site_visits (visitor_id, visited_at);
alter table public.site_visits enable row level security;
revoke all on table public.site_visits from public, anon, authenticated;

create or replace function public.track_site_visit(p_visitor_id uuid, p_page_key text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_visitor_id is null or p_page_key not in ('home', 'account', 'classroom') then
    raise exception 'Invalid visit' using errcode = '22023';
  end if;
  insert into public.site_visits (visitor_id, user_id, page_key)
  values (p_visitor_id, (select auth.uid()), p_page_key);
end;
$$;
revoke all on function public.track_site_visit(uuid, text) from public, anon, authenticated;
grant execute on function public.track_site_visit(uuid, text) to anon, authenticated;

create or replace function public.admin_get_metrics()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Shanghai')::date;
begin
  if not exists (select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin') then
    raise exception '管理员权限不足' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'date', v_today,
    'today', pg_catalog.jsonb_build_object(
      'visitors', (select count(distinct v.visitor_id) from public.site_visits v
        where (v.visited_at at time zone 'Asia/Shanghai')::date = v_today
          and (v.user_id is null or not exists
            (select 1 from public.profiles p where p.id = v.user_id and p.role = 'admin'))),
      'home_visitors', (select count(distinct v.visitor_id) from public.site_visits v
        where (v.visited_at at time zone 'Asia/Shanghai')::date = v_today
          and v.page_key = 'home'
          and (v.user_id is null or not exists
            (select 1 from public.profiles p where p.id = v.user_id and p.role = 'admin'))),
      'page_views', (select count(*) from public.site_visits v
        where (v.visited_at at time zone 'Asia/Shanghai')::date = v_today
          and (v.user_id is null or not exists
            (select 1 from public.profiles p where p.id = v.user_id and p.role = 'admin'))),
      'active_accounts', (select count(distinct v.user_id) from public.site_visits v
        where (v.visited_at at time zone 'Asia/Shanghai')::date = v_today
          and v.user_id is not null
          and not exists (select 1 from public.profiles p
            where p.id = v.user_id and p.role = 'admin')),
      'new_users', (select count(*) from public.profiles p
        where (p.created_at at time zone 'Asia/Shanghai')::date = v_today
          and p.role <> 'admin'),
      'total_users', (select count(*) from public.profiles p where p.role <> 'admin'),
      'new_orders', (select count(distinct coalesce(b.group_id, b.id))
        from public.course_bookings b
        where (b.created_at at time zone 'Asia/Shanghai')::date = v_today),
      'pending_orders', (select count(distinct coalesce(b.group_id, b.id))
        from public.course_bookings b where b.status = 'pending_payment'),
      'pending_amount', (select coalesce(sum(b.price_gbp), 0)
        from public.course_bookings b where b.status = 'pending_payment'),
      'verified_orders', (select count(distinct coalesce(b.group_id, b.id))
        from public.course_bookings b
        where (b.payment_checked_at at time zone 'Asia/Shanghai')::date = v_today),
      'verified_amount', (select coalesce(sum(b.price_gbp), 0)
        from public.course_bookings b
        where (b.payment_checked_at at time zone 'Asia/Shanghai')::date = v_today),
      'upcoming_lessons', (select count(*) from public.course_bookings b
        where b.status = 'confirmed' and b.starts_at >= now()
          and b.starts_at < now() + interval '24 hours'),
      'completed_lessons', (select count(*) from public.course_bookings b
        where (b.completed_at at time zone 'Asia/Shanghai')::date = v_today)
    ),
    'trend', (select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'date', days.day,
        'visitors', (select count(distinct v.visitor_id) from public.site_visits v
          where (v.visited_at at time zone 'Asia/Shanghai')::date = days.day
            and (v.user_id is null or not exists
              (select 1 from public.profiles p where p.id = v.user_id and p.role = 'admin'))),
        'verified_amount', (select coalesce(sum(b.price_gbp), 0)
          from public.course_bookings b
          where (b.payment_checked_at at time zone 'Asia/Shanghai')::date = days.day)
      ) order by days.day), '[]'::jsonb)
      from (select generate_series((v_today - 6)::timestamp, v_today::timestamp,
        interval '1 day')::date as day) days)
  );
end;
$$;
revoke all on function public.admin_get_metrics() from public, anon, authenticated;
grant execute on function public.admin_get_metrics() to authenticated;

commit;
