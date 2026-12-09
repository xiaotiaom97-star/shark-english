-- Run once in the Supabase SQL editor. Booking writes go through these RPCs.
alter table public.course_bookings alter column teacher_id drop not null;
alter table public.course_bookings add column if not exists teacher_name text;
alter table public.course_bookings add column if not exists course_code text;
alter table public.course_bookings add column if not exists duration_minutes integer;
alter table public.course_bookings add column if not exists group_id uuid;
alter table public.course_bookings add column if not exists video_provider text;
alter table public.course_bookings add column if not exists video_room_id text;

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
    select 1 from public.profiles where id = v_user and role = 'student'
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

create or replace function public.change_pending_booking(
  p_booking_id uuid, p_action text, p_new_start timestamptz default null
) returns public.course_bookings
language plpgsql security definer set search_path = '' as $$
declare v_row public.course_bookings;
begin
  select * into v_row from public.course_bookings
  where id = p_booking_id and student_id = (select auth.uid()) for update;
  if not found or v_row.status <> 'pending_payment' then
    raise exception '只有待核款的本人预约可以在线修改'; end if;
  if v_row.starts_at < now() + interval '24 hours' then
    raise exception '距离开课不足 24 小时，请联系鲨鱼英语'; end if;
  if p_action = 'cancel' then
    update public.course_bookings set status = 'cancelled' where id = p_booking_id returning * into v_row;
  elsif p_action = 'reschedule' then
    if p_new_start is null or p_new_start < now() + interval '1 hour'
      or p_new_start > now() + interval '90 days' then raise exception '新时间无效'; end if;
    if exists(select 1 from public.course_bookings b
      where b.student_id = (select auth.uid()) and b.id <> p_booking_id
        and b.status <> 'cancelled'
        and b.starts_at < p_new_start + make_interval(mins => v_row.duration_minutes)
        and b.starts_at + make_interval(mins => coalesce(b.duration_minutes,60)) > p_new_start)
      then raise exception '新时间与你已有的预约冲突'; end if;
    update public.course_bookings set starts_at = p_new_start
      where id = p_booking_id returning * into v_row;
  else raise exception '操作无效'; end if;
  return v_row;
end;
$$;
revoke all on function public.change_pending_booking(uuid,text,timestamptz) from public;
grant execute on function public.change_pending_booking(uuid,text,timestamptz) to authenticated;
