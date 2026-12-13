begin;
create table public.lesson_voov (
 booking_id uuid primary key references public.course_bookings(id) on delete cascade,
 teacher_id uuid not null,
 link text not null unique
);
alter table public.lesson_voov enable row level security;
revoke all on public.lesson_voov from public, anon, authenticated;
create function public.lesson_meeting(p_booking uuid, p_link text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 b public.course_bookings%rowtype;
 actor uuid := auth.uid();
 kind text;
 manager boolean;
 opened boolean;
 room text;
 finish timestamptz;
begin
 select role into kind from public.profiles where id=actor;
 if kind is null then raise exception 'Access denied'; end if;
 select * into b from public.course_bookings where id=p_booking for update;
 if not found or b.status <> 'confirmed' or b.teacher_id is null then raise exception 'Unavailable'; end if;
 manager := kind='admin' or (kind='teacher' and actor=b.teacher_id);
 if not manager and not (kind='student' and actor=b.student_id) then raise exception 'Access denied'; end if;
 finish := b.starts_at+make_interval(mins=>coalesce(b.duration_minutes,60)+15);
 opened := now() between b.starts_at-interval '15 minutes' and finish;
 if p_link is not null then
  if not manager or now()>finish then raise exception 'Access denied'; end if;
  if p_link='' then delete from public.lesson_voov where booking_id=p_booking;
  else
   if length(p_link)>512 or p_link !~ '^https://(voovmeeting[.]com|www[.]voovmeeting[.]com|meeting[.]tencent[.]com)/(s|dm|r|d)/[a-zA-Z0-9_-]+([?][a-zA-Z0-9%_=&.-]+)?$' then raise exception 'Invalid invitation'; end if;
   insert into public.lesson_voov values(p_booking,b.teacher_id,p_link)
   on conflict(booking_id) do update set link=excluded.link,teacher_id=excluded.teacher_id;
  end if;
 end if;
 if (manager or opened) and now()<=finish then
  select link into room from public.lesson_voov where booking_id=p_booking and teacher_id=b.teacher_id;
 end if;
 return jsonb_build_object('manage',manager and now()<=finish,'open',opened,'ended',now()>finish,'link',room,'course',b.course_name,'start',b.starts_at,'role',kind);
end $$;
revoke all on function public.lesson_meeting(uuid,text) from public,anon;
grant execute on function public.lesson_meeting(uuid,text) to authenticated;
commit;
