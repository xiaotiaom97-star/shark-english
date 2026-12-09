-- Run in the Supabase SQL editor after creating a project.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 100),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  birth_date date not null check (birth_date <= current_date - interval '18 years'),
  role text not null default 'student' check (role in ('student','teacher_pending','teacher')),
  created_at timestamptz not null default now()
);

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare requested_role text;
begin
  requested_role := case when new.raw_user_meta_data->>'requested_role' = 'teacher'
    then 'teacher_pending' else 'student' end;
  insert into public.profiles(id, full_name, phone, birth_date, role)
  values (
    new.id,
    trim(new.raw_user_meta_data->>'full_name'),
    trim(new.raw_user_meta_data->>'phone'),
    (new.raw_user_meta_data->>'birth_date')::date,
    requested_role
  );
  return new;
end;
$$;
create trigger create_profile_after_signup after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create table if not exists public.course_bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  teacher_id uuid not null references public.profiles(id),
  course_name text not null,
  starts_at timestamptz not null,
  price_gbp numeric(10,2) not null check (price_gbp >= 0),
  status text not null default 'pending_payment'
    check (status in ('pending_payment','paid','confirmed','completed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.course_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.course_bookings(id),
  student_id uuid not null references public.profiles(id),
  teacher_id uuid not null references public.profiles(id),
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(comment) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.course_bookings enable row level security;
alter table public.course_reviews enable row level security;
create or replace function public.is_approved_teacher(candidate uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = candidate and role = 'teacher');
$$;
revoke all on function public.is_approved_teacher(uuid) from public;
grant execute on function public.is_approved_teacher(uuid) to authenticated;
revoke all on public.profiles, public.course_bookings, public.course_reviews from anon, authenticated;
grant select on public.profiles, public.course_bookings, public.course_reviews to authenticated;
grant insert on public.course_reviews to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy "profile owner reads own" on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy "profile owner edits contact" on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "student or teacher reads bookings" on public.course_bookings for select to authenticated
using (student_id = (select auth.uid()) or
  (teacher_id = (select auth.uid()) and public.is_approved_teacher((select auth.uid()))));
create policy "review owner or teacher reads" on public.course_reviews for select to authenticated
using (student_id = (select auth.uid()) or
  (teacher_id = (select auth.uid()) and public.is_approved_teacher((select auth.uid()))));
create policy "student reviews completed lesson" on public.course_reviews for insert to authenticated
with check (student_id = (select auth.uid()) and exists
  (select 1 from public.course_bookings b where b.id = booking_id
    and b.student_id = student_id and b.teacher_id = teacher_id and b.status = 'completed'));

-- Promote a verified teacher and change payment status only in a trusted admin environment.
-- Never expose the service_role key in website JavaScript.
