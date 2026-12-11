-- Run once in Supabase SQL Editor. Do not put a service_role key in the browser.
begin;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'teacher_pending', 'teacher', 'admin'));

alter table public.course_bookings
  add column if not exists payment_checked_at timestamptz,
  add column if not exists payment_note text,
  add column if not exists completed_at timestamptz;

create or replace function public.admin_get_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  ) then raise exception '管理员权限不足' using errcode = '42501'; end if;

  return pg_catalog.jsonb_build_object(
    'bookings', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(row_data) order by row_data.created_at desc)
      from (
        select b.id, b.group_id, b.student_id, p.full_name as student_name,
          p.phone as student_phone, u.email as student_email,
          b.teacher_id, b.teacher_name, b.course_name, b.course_code,
          b.starts_at, b.duration_minutes, b.price_gbp, b.status,
          b.created_at, b.payment_checked_at, b.payment_note, b.completed_at
        from public.course_bookings b
        join public.profiles p on p.id = b.student_id
        join auth.users u on u.id = b.student_id
        order by b.created_at desc limit 500
      ) row_data
    ), '[]'::jsonb),
    'teachers', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'email', u.email
      ) order by p.full_name)
      from public.profiles p join auth.users u on u.id = p.id
      where p.role = 'teacher'
    ), '[]'::jsonb),
    'applications', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'phone', p.phone, 'email', u.email
      ) order by p.created_at desc)
      from public.profiles p join auth.users u on u.id = p.id
      where p.role = 'teacher_pending' and u.email_confirmed_at is not null
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_get_overview() from public, anon, authenticated;
grant execute on function public.admin_get_overview() to authenticated;

create or replace function public.admin_mark_paid(p_booking_id uuid, p_payment_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_group uuid; v_count integer;
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    then raise exception '管理员权限不足' using errcode = '42501'; end if;
  if pg_catalog.char_length(pg_catalog.btrim(coalesce(p_payment_note, ''))) not between 3 and 200
    then raise exception '请填写 3–200 字的微信收款核对备注'; end if;
  select group_id into v_group from public.course_bookings where id = p_booking_id;
  if not found then raise exception '预约不存在'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(coalesce(v_group, p_booking_id)::text));
  perform 1 from public.course_bookings
  where id = p_booking_id or (v_group is not null and group_id = v_group)
  for update;
  if exists (
    select 1 from public.course_bookings
    where (id = p_booking_id or (v_group is not null and group_id = v_group))
      and status <> 'pending_payment'
  ) then raise exception '本预约或套餐已有非待付款课程，请逐条核查'; end if;
  update public.course_bookings set status = 'paid',
    payment_checked_at = now(), payment_note = pg_catalog.btrim(p_payment_note)
  where id = p_booking_id or (v_group is not null and group_id = v_group);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.admin_mark_paid(uuid,text) from public, anon, authenticated;
grant execute on function public.admin_mark_paid(uuid,text) to authenticated;

create or replace function public.admin_assign_teacher(p_booking_id uuid, p_teacher_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.course_bookings;
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    then raise exception '管理员权限不足' using errcode = '42501'; end if;
  select * into v_row from public.course_bookings where id = p_booking_id for update;
  if not found or v_row.status <> 'paid' then raise exception '只能给已核实付款的课程分配老师'; end if;
  if v_row.starts_at <= now() then raise exception '课程开始时间已过，请先联系学生处理'; end if;
  if not exists (select 1 from public.profiles where id = p_teacher_id and role = 'teacher')
    then raise exception '请选择已审核的老师'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_teacher_id::text));
  if exists (
    select 1 from public.course_bookings b
    where b.teacher_id = p_teacher_id and b.id <> p_booking_id
      and b.status = 'confirmed'
      and b.starts_at < v_row.starts_at + pg_catalog.make_interval(mins => coalesce(v_row.duration_minutes,60))
      and b.starts_at + pg_catalog.make_interval(mins => coalesce(b.duration_minutes,60)) > v_row.starts_at
  ) then raise exception '老师该时段已有课程'; end if;
  update public.course_bookings set teacher_id = p_teacher_id, status = 'confirmed'
  where id = p_booking_id;
end;
$$;
revoke all on function public.admin_assign_teacher(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_assign_teacher(uuid,uuid) to authenticated;

create or replace function public.admin_complete_booking(p_booking_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.course_bookings;
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    then raise exception '管理员权限不足' using errcode = '42501'; end if;
  select * into v_row from public.course_bookings where id = p_booking_id for update;
  if not found or v_row.status <> 'confirmed' then raise exception '只能标记已确认的课程'; end if;
  if v_row.starts_at + pg_catalog.make_interval(mins => coalesce(v_row.duration_minutes,60)) > now()
    then raise exception '课程尚未结束'; end if;
  update public.course_bookings set status = 'completed', completed_at = now()
  where id = p_booking_id;
end;
$$;
revoke all on function public.admin_complete_booking(uuid) from public, anon, authenticated;
grant execute on function public.admin_complete_booking(uuid) to authenticated;

create or replace function public.admin_approve_teacher(p_teacher_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    then raise exception '管理员权限不足' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = p_teacher_id and email_confirmed_at is not null)
    then raise exception '老师邮箱尚未验证'; end if;
  update public.profiles set role = 'teacher'
  where id = p_teacher_id and role = 'teacher_pending';
  if not found then raise exception '找不到待审核老师'; end if;
end;
$$;
revoke all on function public.admin_approve_teacher(uuid) from public, anon, authenticated;
grant execute on function public.admin_approve_teacher(uuid) to authenticated;

commit;
