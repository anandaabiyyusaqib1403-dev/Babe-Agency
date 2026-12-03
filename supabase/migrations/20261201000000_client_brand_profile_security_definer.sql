-- The RPC deliberately updates client, portfolio, and brief records atomically.
-- Recreate it as a definer function so active-member authorization and internal
-- validation do not depend on table RLS policies that do not cover clients.
alter function public.save_client_brand_profile(uuid, jsonb)
  security definer
  set search_path = '';

revoke all on function public.save_client_brand_profile(uuid, jsonb) from public, anon;
grant execute on function public.save_client_brand_profile(uuid, jsonb) to authenticated;
