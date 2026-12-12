begin;
create table if not exists public.friendships (
 id uuid primary key default gen_random_uuid(),
 requester_id uuid not null references public.profiles(id),
 addressee_id uuid not null references public.profiles(id),
 status text not null default 'pending' check(status in ('pending','accepted','declined')),
 created_at timestamptz not null default now(),
 check(requester_id <> addressee_id)
);
create unique index if not exists friendships_pair on public.friendships
 (least(requester_id,addressee_id),greatest(requester_id,addressee_id));
create table if not exists public.direct_messages (
 id bigint generated always as identity primary key,
 sender_id uuid not null references public.profiles(id),
 recipient_id uuid not null references public.profiles(id),
 body text not null check(char_length(body) between 1 and 2000),
 created_at timestamptz not null default now(),
 check(sender_id <> recipient_id)
);
create index if not exists direct_messages_pair on public.direct_messages(sender_id,recipient_id,created_at desc);
alter table public.friendships enable row level security;
alter table public.direct_messages enable row level security;
revoke all on public.friendships,public.direct_messages from anon,authenticated;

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
  'admins',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name))
    from public.profiles p where p.role='admin'
    and exists(select 1 from public.profiles mine where mine.id=me and mine.role in ('teacher','teacher_pending'))),'[]'::jsonb)
  ,'teachers',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role))
    from public.profiles p where p.role in ('teacher','teacher_pending')
    and exists(select 1 from public.profiles mine where mine.id=me and mine.role='admin')),'[]'::jsonb)
 );
end $$;
create or replace function public.request_friend(p_email text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid()); target uuid;
begin
 if me is null then raise exception '请先登录'; end if;
 select u.id into target from auth.users u join public.profiles p on p.id=u.id
 where lower(u.email)=lower(trim(p_email)) and u.email_confirmed_at is not null and p.role<>'admin';
 if target is null or target=me then raise exception '未找到可添加的账号'; end if;
 if exists(select 1 from public.friendships f where
   (f.requester_id=me and f.addressee_id=target) or (f.requester_id=target and f.addressee_id=me)) then
   update public.friendships set requester_id=me,addressee_id=target,status='pending',created_at=now()
   where status='declined' and
   ((requester_id=me and addressee_id=target) or (requester_id=target and addressee_id=me));
   if not found then raise exception '好友申请已发送或你们已是好友'; end if;
 else
   insert into public.friendships(requester_id,addressee_id) values(me,target);
 end if;
end $$;
create or replace function public.respond_friend(p_id uuid,p_accept boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.friendships set status=case when p_accept then 'accepted' else 'declined' end
 where id=p_id and addressee_id=(select auth.uid()) and status='pending';
 if not found then raise exception '申请不存在或已处理'; end if;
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
 ) then raise exception '只能与好友或平台管理员聊天'; end if;
 return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at)
 from (select id,sender_id,body,created_at from public.direct_messages
 where (sender_id=me and recipient_id=p_peer) or (sender_id=p_peer and recipient_id=me)
 order by created_at desc limit 100) m),'[]'::jsonb);
end $$;
create or replace function public.send_community_message(p_peer uuid,p_body text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid()); clean text := trim(p_body);
begin
 if me is null or clean is null or length(clean) not between 1 and 2000 then raise exception '消息长度须为 1 至 2000 字'; end if;
 perform public.community_messages(p_peer);
 insert into public.direct_messages(sender_id,recipient_id,body) values(me,p_peer,clean);
end $$;
revoke all on function public.community_contacts(),public.request_friend(text),public.respond_friend(uuid,boolean),public.community_messages(uuid),public.send_community_message(uuid,text) from public,anon,authenticated;
grant execute on function public.community_contacts(),public.request_friend(text),public.respond_friend(uuid,boolean),public.community_messages(uuid),public.send_community_message(uuid,text) to authenticated;

create table if not exists public.vocab_settings(
 user_id uuid primary key references public.profiles(id),daily_goal integer not null default 10 check(daily_goal between 5 and 50)
);
create table if not exists public.vocab_progress(
 user_id uuid not null references public.profiles(id),word_id text not null,
 learned_at timestamptz not null default now(),reviewed_at timestamptz,
 next_review_on date not null default current_date,repetitions integer not null default 0,
 primary key(user_id,word_id)
);
alter table public.vocab_settings enable row level security;
alter table public.vocab_progress enable row level security;
revoke all on public.vocab_settings,public.vocab_progress from anon,authenticated;
grant select,insert,update on public.vocab_settings,public.vocab_progress to authenticated;
create policy "own vocab settings" on public.vocab_settings for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy "own vocab progress" on public.vocab_progress for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
commit;
