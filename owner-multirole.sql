-- Run in the Shark English Supabase SQL editor before publishing the three-view UI.
begin;

create or replace function public.is_school_owner_admin(candidate uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select candidate = (select auth.uid()) and exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = candidate and p.role = 'admin'
      and lower(u.email) = 'zy382@exeter.ac.uk'
  );
$$;
revoke all on function public.is_school_owner_admin(uuid) from public, anon;
grant execute on function public.is_school_owner_admin(uuid) to authenticated;

drop policy if exists "owner reads own teaching bookings" on public.course_bookings;
create policy "owner reads own teaching bookings" on public.course_bookings
for select to authenticated using (
  teacher_id = (select auth.uid())
  and public.is_school_owner_admin((select auth.uid()))
);
drop policy if exists "owner reads own teaching reviews" on public.course_reviews;
create policy "owner reads own teaching reviews" on public.course_reviews
for select to authenticated using (
  teacher_id = (select auth.uid())
  and public.is_school_owner_admin((select auth.uid()))
);

create or replace function public.admin_assign_teacher(p_booking_id uuid, p_teacher_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.course_bookings;
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
    then raise exception '管理员权限不足' using errcode = '42501'; end if;
  select * into v_row from public.course_bookings where id = p_booking_id for update;
  if not found or v_row.status <> 'paid' then raise exception '只能给已核实付款的课程分配老师'; end if;
  if v_row.starts_at <= now() then raise exception '课程开始时间已过，请先联系学生处理'; end if;
  if not exists (
    select 1 from public.profiles where id = p_teacher_id and role = 'teacher'
  ) and not (p_teacher_id = (select auth.uid()) and public.is_school_owner_admin(p_teacher_id))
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

create or replace function public.create_course_booking(
  p_teacher_name text, p_course_code text, p_starts_at timestamptz[]
) returns setof public.course_bookings
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_count integer := coalesce(array_length(p_starts_at, 1), 0);
  v_price numeric(10,2);
  v_duration integer;
  v_name text;
  v_group uuid;
  v_start timestamptz;
  v_row public.course_bookings;
begin
  if v_user is null or not exists (
    select 1 from public.profiles where id = v_user and
      (role = 'student' or public.is_school_owner_admin(v_user))
  ) then raise exception '请先登录已验证的学生账号'; end if;
  if p_teacher_name not in ('Olivia Bennett','James Wilson','Sophie Turner','Daniel Clarke','Emily Harris','William Scott')
    then raise exception '请选择页面上的老师'; end if;
  if p_course_code = 'talk' then
    v_name := 'Small Talk'; v_price := 6; v_duration := 25;
  elsif p_course_code = 'general' then
    v_name := '日常英语'; v_price := 15; v_duration := 60;
  elsif p_course_code = 'ielts' then
    v_name := '雅思口语'; v_price := 17; v_duration := 60;
  else raise exception '课程类型无效'; end if;
  if v_count not in (1, 3, 5) or (v_count = 5 and p_course_code <> 'talk')
    or (v_count = 3 and p_course_code = 'talk')
    then raise exception '课时数量无效'; end if;
  if v_count > 1 then v_group := pg_catalog.gen_random_uuid(); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_user::text));
  for v_start in select unnest(p_starts_at) loop
    if v_start is null or v_start < now() + interval '1 hour' or v_start > now() + interval '90 days'
      then raise exception '上课时间须在未来 90 天内'; end if;
    if (select count(*) from unnest(p_starts_at) s
      where s < v_start + make_interval(mins => v_duration)
        and s + make_interval(mins => v_duration) > v_start) > 1
      then raise exception '所选课时相互重叠'; end if;
    if exists(select 1 from public.course_bookings b
      where b.student_id = v_user and b.status <> 'cancelled'
        and b.starts_at < v_start + make_interval(mins => v_duration)
        and b.starts_at + make_interval(mins => coalesce(b.duration_minutes, 60)) > v_start)
      then raise exception '你已有重叠的预约'; end if;
  end loop;
  for v_start in select unnest(p_starts_at) loop
    insert into public.course_bookings
      (student_id, teacher_id, teacher_name, course_code, course_name,
       starts_at, duration_minutes, group_id, price_gbp, status)
    values (v_user, null, p_teacher_name, p_course_code, v_name,
      v_start, v_duration, v_group,
      case when v_count > 1 then round(v_price * .9, 2) else v_price end,
      'pending_payment') returning * into v_row;
    return next v_row;
  end loop;
end;
$$;
revoke all on function public.create_course_booking(text,text,timestamptz[]) from public;
grant execute on function public.create_course_booking(text,text,timestamptz[]) to authenticated;

commit;
