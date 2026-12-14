-- Teacher profiles, private CVs, account roster and lesson messaging.
begin;

create table if not exists public.teacher_preapprovals (
  email text primary key,
  approved_at timestamptz not null default now()
);
alter table public.teacher_preapprovals enable row level security;
revoke all on public.teacher_preapprovals from public, anon, authenticated;
insert into public.teacher_preapprovals(email) values ('starcreteinv@gmail.com')
on conflict (email) do nothing;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare requested_role text;
begin
  requested_role := case
    when new.raw_user_meta_data->>'requested_role' = 'teacher' and exists (
      select 1 from public.teacher_preapprovals where email=lower(new.email)
    ) then 'teacher'
    when new.raw_user_meta_data->>'requested_role' = 'teacher' then 'teacher_pending'
    else 'student' end;
  insert into public.profiles(id, full_name, phone, birth_date, role)
  values (new.id, trim(new.raw_user_meta_data->>'full_name'),
    trim(new.raw_user_meta_data->>'phone'),
    (new.raw_user_meta_data->>'birth_date')::date, requested_role);
  return new;
end;
$$;

create or replace function public.can_edit_teacher_profile(candidate uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select candidate=(select auth.uid()) and exists (
    select 1 from public.profiles p where p.id=candidate and
    (p.role in ('teacher_pending','teacher') or public.is_school_owner_admin(candidate))
  );
$$;
revoke all on function public.can_edit_teacher_profile(uuid) from public, anon;
grant execute on function public.can_edit_teacher_profile(uuid) to authenticated;

create table if not exists public.teacher_profiles (
  teacher_id uuid primary key references public.profiles(id) on delete cascade,
  headline text not null default '' check (char_length(headline)<=160),
  bio text not null default '' check (char_length(bio)<=2000),
  cv_summary text not null default '' check (char_length(cv_summary)<=3000),
  photo_path text check (photo_path is null or char_length(photo_path)<=250),
  cv_path text check (cv_path is null or char_length(cv_path)<=250),
  rate_talk numeric(8,2) not null default 6 check (rate_talk between 5 and 100),
  rate_general numeric(8,2) not null default 15 check (rate_general between 5 and 150),
  rate_ielts numeric(8,2) not null default 17 check (rate_ielts between 5 and 150),
  updated_at timestamptz not null default now()
);
alter table public.teacher_profiles enable row level security;
revoke all on public.teacher_profiles from public, anon, authenticated;
grant select,insert,update on public.teacher_profiles to authenticated;
drop policy if exists "teacher owns profile" on public.teacher_profiles;
create policy "teacher owns profile" on public.teacher_profiles
for all to authenticated
using (teacher_id=(select auth.uid()) and public.can_edit_teacher_profile((select auth.uid())))
with check (teacher_id=(select auth.uid()) and public.can_edit_teacher_profile((select auth.uid())));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('teacher-photos','teacher-photos',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('teacher-cvs','teacher-cvs',false,10485760,array['application/pdf'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "teachers upload own assets" on storage.objects;
create policy "teachers upload own assets" on storage.objects
for insert to authenticated with check (
  bucket_id in ('teacher-photos','teacher-cvs')
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and public.can_edit_teacher_profile((select auth.uid()))
);
drop policy if exists "teachers read own cv" on storage.objects;
create policy "teachers read own cv" on storage.objects
for select to authenticated using (
  bucket_id='teacher-cvs' and
  ((storage.foldername(name))[1]=(select auth.uid())::text
   or public.is_school_owner_admin((select auth.uid())))
);

create or replace function public.teacher_student_roster()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if not public.can_edit_teacher_profile(actor) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.name)
    from (select distinct on (b.student_id) b.student_id id,p.full_name name,u.email
      from public.course_bookings b join public.profiles p on p.id=b.student_id
      join auth.users u on u.id=b.student_id
      where b.teacher_id=actor and b.status in ('confirmed','completed')
      order by b.student_id,b.starts_at desc) s),'[]'::jsonb);
end;
$$;
revoke all on function public.teacher_student_roster() from public,anon;
grant execute on function public.teacher_student_roster() to authenticated;

create or replace function public.admin_list_accounts()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles where id=(select auth.uid()) and role='admin')
    then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',u.id,'email',u.email,'created_at',u.created_at,
    'verified',u.email_confirmed_at is not null,
    'name',p.full_name,'phone',p.phone,'role',p.role,
    'headline',t.headline,'bio',t.bio,'cv_summary',t.cv_summary,
    'photo_path',t.photo_path,'cv_path',t.cv_path,
    'rate_talk',t.rate_talk,'rate_general',t.rate_general,'rate_ielts',t.rate_ielts
  ) order by u.created_at desc)
  from auth.users u join public.profiles p on p.id=u.id
  left join public.teacher_profiles t on t.teacher_id=u.id),'[]'::jsonb);
end;
$$;
revoke all on function public.admin_list_accounts() from public,anon,authenticated;
grant execute on function public.admin_list_accounts() to authenticated;

create or replace function public.community_contacts()
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid());
begin
 if me is null then raise exception '请先登录'; end if;
 return jsonb_build_object(
  'friends',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.friendships f join public.profiles p on p.id=case when f.requester_id=me then f.addressee_id else f.requester_id end
    where f.status='accepted' and me in (f.requester_id,f.addressee_id)),'[]'::jsonb),
  'incoming',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',p.full_name))
    from public.friendships f join public.profiles p on p.id=f.requester_id
    where f.addressee_id=me and f.status='pending'),'[]'::jsonb),
  'outgoing',coalesce((select jsonb_agg(jsonb_build_object('name',p.full_name))
    from public.friendships f join public.profiles p on p.id=f.addressee_id
    where f.requester_id=me and f.status='pending'),'[]'::jsonb),
  'admins',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.profiles p where p.role='admin'
    and exists(select 1 from public.profiles mine where mine.id=me and mine.role in ('teacher','teacher_pending'))),'[]'::jsonb),
  'teachers',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.profiles p where p.role in ('teacher','teacher_pending')
    and exists(select 1 from public.profiles mine where mine.id=me and mine.role='admin')),'[]'::jsonb),
  'students',coalesce((select jsonb_agg(distinct jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.course_bookings b join public.profiles p on p.id=b.student_id
    where b.teacher_id=me and b.status in ('confirmed','completed')),'[]'::jsonb),
  'assigned_teachers',coalesce((select jsonb_agg(distinct jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.course_bookings b join public.profiles p on p.id=b.teacher_id
    where b.student_id=me and b.status in ('confirmed','completed')),'[]'::jsonb)
 );
end $$;

create or replace function public.community_messages(p_peer uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid());
begin
 if me is null or not exists(
   select 1 from public.friendships f where f.status='accepted'
   and ((f.requester_id=me and f.addressee_id=p_peer) or (f.addressee_id=me and f.requester_id=p_peer))
 ) and not exists(
   select 1 from public.profiles a,public.profiles b where a.id=me and b.id=p_peer
   and ((a.role in ('teacher','teacher_pending') and b.role='admin')
     or (a.role='admin' and b.role in ('teacher','teacher_pending')))
 ) and not exists (
   select 1 from public.course_bookings b where b.status in ('confirmed','completed')
   and ((b.teacher_id=me and b.student_id=p_peer) or (b.student_id=me and b.teacher_id=p_peer))
 ) then raise exception '只能与好友、已分配的师生或平台管理员聊天'; end if;
 return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at)
 from (select id,sender_id,body,created_at from public.direct_messages
 where (sender_id=me and recipient_id=p_peer) or (sender_id=p_peer and recipient_id=me)
 order by created_at desc limit 100) m),'[]'::jsonb);
end $$;

commit;
