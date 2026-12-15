-- Publish the school owner as a bookable tutor while retaining the admin role.
-- A separate owner-only action confirms one complimentary test lesson without recording payment.
begin;

insert into public.teacher_profiles (teacher_id, headline, bio)
select p.id, '鲨鱼英语创办人 · 口语体验课', '一起体验鲨鱼英语的一对一线上口语课堂。'
from public.profiles p join auth.users u on u.id=p.id
where p.role='admin' and lower(u.email)='zy382@exeter.ac.uk'
on conflict (teacher_id) do nothing;

create or replace function public.public_list_teachers()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,
    'name',case when p.role='admin' then '鲨鱼英语 · 创办人' else p.full_name end,
    'headline',coalesce(t.headline,''),'bio',coalesce(t.bio,''),'photo_path',t.photo_path,
    'rate_talk',coalesce(t.rate_talk,6),'rate_general',coalesce(t.rate_general,15),
    'rate_ielts',coalesce(t.rate_ielts,17)
  ) order by p.created_at desc),'[]'::jsonb)
  from public.profiles p
  join auth.users u on u.id=p.id
  left join public.teacher_profiles t on t.teacher_id=p.id
  where p.role='teacher' or (p.role='admin' and lower(u.email)='zy382@exeter.ac.uk');
$$;
revoke all on function public.public_list_teachers() from public;
grant execute on function public.public_list_teachers() to anon,authenticated;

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
  v_teacher_id uuid;
  v_teacher_name text := p_teacher_name;
  v_rates public.teacher_profiles%rowtype;
begin
  if v_user is null or not exists (
    select 1 from public.profiles where id = v_user and
      (role = 'student' or public.is_school_owner_admin(v_user))
  ) then raise exception '请先登录已验证的学生账号'; end if;
  if p_teacher_name ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    v_teacher_id:=p_teacher_name::uuid;
    select case when p.role='admin' then '鲨鱼英语 · 创办人' else p.full_name end
      into v_teacher_name
    from public.profiles p join auth.users u on u.id=p.id
    where p.id=v_teacher_id and
      (p.role='teacher' or (p.role='admin' and lower(u.email)='zy382@exeter.ac.uk'));
    if not found then raise exception '老师尚未开放预约'; end if;
    select * into v_rates from public.teacher_profiles where teacher_id=v_teacher_id;
  elsif p_teacher_name not in ('Olivia Bennett','James Wilson','Sophie Turner','Daniel Clarke','Emily Harris','William Scott')
    then raise exception '请选择页面上的老师'; end if;
  if p_course_code = 'talk' then
    v_name := 'Small Talk'; v_price := coalesce(v_rates.rate_talk,6); v_duration := 25;
  elsif p_course_code = 'general' then
    v_name := '日常英语'; v_price := coalesce(v_rates.rate_general,15); v_duration := 60;
  elsif p_course_code = 'ielts' then
    v_name := '雅思口语'; v_price := coalesce(v_rates.rate_ielts,17); v_duration := 60;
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
      (student_id, teacher_id, requested_teacher_id, teacher_name, course_code, course_name,
       starts_at, duration_minutes, group_id, price_gbp, status)
    values (v_user, null, v_teacher_id, v_teacher_name, p_course_code, v_name,
      v_start, v_duration, v_group,
      case when v_count > 1 then round(v_price * .9, 2) else v_price end,
      'pending_payment') returning * into v_row;
    return next v_row;
  end loop;
end;
$$;
revoke all on function public.create_course_booking(text,text,timestamptz[]) from public;
grant execute on function public.create_course_booking(text,text,timestamptz[]) to authenticated;

create or replace function public.admin_confirm_owner_test(p_booking_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_booking public.course_bookings; v_owner uuid := (select auth.uid());
begin
  if not public.is_school_owner_admin(v_owner) then
    raise exception '仅学校管理员本人可确认测试课' using errcode='42501';
  end if;
  select * into v_booking from public.course_bookings where id=p_booking_id for update;
  if not found or v_booking.status<>'pending_payment' or v_booking.group_id is not null
    or v_booking.requested_teacher_id is distinct from v_owner
    or v_booking.student_id=v_owner then
    raise exception '只可确认其他学生预约本人的单节待付款课程';
  end if;
  if v_booking.starts_at<=now() then raise exception '课程开始时间已过'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_owner::text));
  if exists (
    select 1 from public.course_bookings b
    where b.teacher_id=v_owner and b.id<>p_booking_id and b.status='confirmed'
      and b.starts_at<v_booking.starts_at+pg_catalog.make_interval(mins=>v_booking.duration_minutes)
      and b.starts_at+pg_catalog.make_interval(mins=>coalesce(b.duration_minutes,60))>v_booking.starts_at
  ) then raise exception '这个时段已有课程'; end if;
  update public.course_bookings set teacher_id=v_owner, status='confirmed', price_gbp=0,
    payment_checked_at=null, payment_note='免费内部测试课，未收款'
  where id=p_booking_id;
end;
$$;
revoke all on function public.admin_confirm_owner_test(uuid) from public,anon,authenticated;
grant execute on function public.admin_confirm_owner_test(uuid) to authenticated;
commit;
