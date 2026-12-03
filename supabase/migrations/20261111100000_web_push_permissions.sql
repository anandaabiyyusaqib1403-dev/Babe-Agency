grant update on public.push_subscriptions to authenticated;
drop policy if exists push_subscriptions_own_update on public.push_subscriptions;
create policy push_subscriptions_own_update on public.push_subscriptions
  for update to authenticated
  using (member_id = (select auth.uid()) and (select public.is_active_agency_member()))
  with check (member_id = (select auth.uid()) and (select public.is_active_agency_member()));
