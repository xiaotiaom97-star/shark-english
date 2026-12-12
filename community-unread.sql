begin;

-- Existing conversations had no read state. Start badges with new messages.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='direct_messages'
      and column_name='read_at'
  ) then
    alter table public.direct_messages add column read_at timestamptz;
    update public.direct_messages set read_at = now() where read_at is null;
  end if;
end $$;

create index if not exists direct_messages_unread
  on public.direct_messages(recipient_id, sender_id, id)
  where read_at is null;

create or replace function public.community_unread_counts()
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception '请先登录'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.direct_messages
      where recipient_id=me and read_at is null),
    'by_sender', coalesce((
      select jsonb_object_agg(sender_id::text, message_count)
      from (
        select sender_id, count(*) as message_count
        from public.direct_messages
        where recipient_id=me and read_at is null
        group by sender_id
      ) counts
    ), '{}'::jsonb)
  );
end $$;

create or replace function public.mark_community_read(p_peer uuid, p_through_id bigint)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception '请先登录'; end if;
  if p_peer is null or p_through_id is null then return; end if;
  update public.direct_messages
    set read_at=now()
    where recipient_id=me and sender_id=p_peer
      and id<=p_through_id and read_at is null;
end $$;

revoke all on function public.community_unread_counts(),
  public.mark_community_read(uuid,bigint) from public,anon,authenticated;
grant execute on function public.community_unread_counts(),
  public.mark_community_read(uuid,bigint) to authenticated;

commit;
