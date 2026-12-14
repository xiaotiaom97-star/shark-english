-- Approved teachers become bookable and their saved rates reach checkout.
begin;
alter table public.course_bookings add column if not exists requested_teacher_id uuid references public.profiles(id);

create or replace function public.public_list_teachers()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'name',p.full_name,'headline',coalesce(t.headline,''),
    'bio',coalesce(t.bio,''),'photo_path',t.photo_path,
    'rate_talk',coalesce(t.rate_talk,6),'rate_general',coalesce(t.rate_general,15),
    'rate_ielts',coalesce(t.rate_ielts,17)
  ) order by p.created_at desc),'[]'::jsonb)
  from public.profiles p left join public.teacher_profiles t on t.teacher_id=p.id
  where p.role='teacher';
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
    select p.full_name into v_teacher_name from public.profiles p
      where p.id=v_teacher_id and p.role='teacher';
    if not found then raise exception '老师尚未通过审核'; end if;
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
commit;
