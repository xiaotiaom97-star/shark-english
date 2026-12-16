begin;
create table if not exists public.teacher_availability (
 id uuid primary key default gen_random_uuid(),
 teacher_id uuid not null references public.profiles(id) on delete cascade,
 starts_at timestamptz not null, ends_at timestamptz not null,
 check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours')
);
alter table public.teacher_availability enable row level security;
revoke all on public.teacher_availability from public, anon, authenticated;

create or replace function public.teacher_availability_save(p_start timestamptz,p_end timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();
begin
 if not exists(select 1 from public.profiles where id=me and (role='teacher' or public.is_school_owner_admin(me))) then raise exception 'Teacher access required'; end if;
 if p_start<now() or p_start>now()+interval '90 days' or p_end<=p_start or p_end>p_start+interval '12 hours' then raise exception 'Please choose a future period within 90 days, up to 12 hours'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(me::text));
 if exists(select 1 from public.teacher_availability a where a.teacher_id=me and a.starts_at<p_end and a.ends_at>p_start) then raise exception 'Availability periods overlap'; end if;
 insert into public.teacher_availability(teacher_id,starts_at,ends_at) values(me,p_start,p_end);
end $$;

create or replace function public.teacher_availability_mine()
returns table(id uuid,starts_at timestamptz,ends_at timestamptz) language sql stable security definer set search_path='' as $$
 select a.id,a.starts_at,a.ends_at from public.teacher_availability a where a.teacher_id=auth.uid() and a.ends_at>now() order by a.starts_at;
$$;
create or replace function public.teacher_availability_remove(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare a public.teacher_availability; me uuid:=auth.uid();
begin
 select * into a from public.teacher_availability where id=p_id and teacher_id=me;
 if not found then raise exception 'Availability not found'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(me::text));
 if exists(select 1 from public.course_bookings b where (b.requested_teacher_id=me or b.teacher_id=me) and b.status in ('pending_payment','paid','confirmed') and b.starts_at<a.ends_at and b.starts_at+make_interval(mins=>coalesce(b.duration_minutes,60))>a.starts_at) then raise exception 'This period contains an existing booking; contact support'; end if;
 delete from public.teacher_availability where id=p_id and teacher_id=me;
end $$;

create or replace function public.public_teacher_slots(p_teacher uuid,p_from timestamptz,p_to timestamptz,p_minutes integer)
returns table(starts_at timestamptz) language sql stable security definer set search_path='' as $$
 select s from public.teacher_availability a cross join lateral pg_catalog.generate_series(a.starts_at,a.ends_at-make_interval(mins=>p_minutes),interval '30 minutes') s
 where a.teacher_id=p_teacher and p_minutes in (25,60) and p_to>p_from and p_to<=p_from+interval '3 days'
 and s>=p_from and s<p_to and s>=now()+interval '1 hour'
 and not exists(select 1 from public.course_bookings b where (b.requested_teacher_id=p_teacher or b.teacher_id=p_teacher) and b.status in ('pending_payment','paid','confirmed') and b.starts_at<s+make_interval(mins=>p_minutes) and b.starts_at+make_interval(mins=>coalesce(b.duration_minutes,60))>s)
 order by s;
$$;

create or replace function public.enforce_teacher_availability()
returns trigger language plpgsql security definer set search_path='' as $$
declare tutor uuid; finish timestamptz;
begin
 if new.status not in ('pending_payment','paid','confirmed') then return new; end if;
 tutor:=coalesce(new.teacher_id,new.requested_teacher_id);
 if tutor is null then raise exception '请选择已审核老师'; end if;
 if tg_op='UPDATE' and new.starts_at=old.starts_at and new.duration_minutes=old.duration_minutes and new.teacher_id is not distinct from old.teacher_id and new.requested_teacher_id is not distinct from old.requested_teacher_id and old.status in ('pending_payment','paid','confirmed') then return new; end if;
 if tg_op='UPDATE' and new.starts_at=old.starts_at and new.duration_minutes=old.duration_minutes and old.teacher_id is null and new.teacher_id=old.requested_teacher_id and new.requested_teacher_id=old.requested_teacher_id and old.status in ('pending_payment','paid','confirmed') then return new; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(tutor::text));
 finish:=new.starts_at+make_interval(mins=>coalesce(new.duration_minutes,60));
 if not exists(select 1 from public.teacher_availability a where a.teacher_id=tutor and a.starts_at<=new.starts_at and a.ends_at>=finish and extract(epoch from (new.starts_at-a.starts_at))::bigint % 1800=0) then raise exception '老师尚未开放此时段，请重新选择'; end if;
 if exists(select 1 from public.course_bookings b where b.id<>new.id and (b.requested_teacher_id=tutor or b.teacher_id=tutor) and b.status in ('pending_payment','paid','confirmed') and b.starts_at<finish and b.starts_at+make_interval(mins=>coalesce(b.duration_minutes,60))>new.starts_at) then raise exception '老师这个时间已被预约，请选择其他时间'; end if;
 return new;
end $$;
drop trigger if exists enforce_teacher_availability on public.course_bookings;
create trigger enforce_teacher_availability before insert or update of starts_at,duration_minutes,teacher_id,requested_teacher_id,status on public.course_bookings for each row execute function public.enforce_teacher_availability();
revoke all on function public.teacher_availability_save(timestamptz,timestamptz),public.teacher_availability_mine(),public.teacher_availability_remove(uuid),public.public_teacher_slots(uuid,timestamptz,timestamptz,integer),public.enforce_teacher_availability() from public,anon,authenticated;
grant execute on function public.teacher_availability_save(timestamptz,timestamptz),public.teacher_availability_mine(),public.teacher_availability_remove(uuid) to authenticated;
grant execute on function public.public_teacher_slots(uuid,timestamptz,timestamptz,integer) to anon,authenticated;
commit;
