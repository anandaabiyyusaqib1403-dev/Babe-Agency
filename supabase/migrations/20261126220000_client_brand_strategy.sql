alter table public.client_briefs
  add column if not exists brand_strategy_data jsonb not null default '{}'::jsonb;

alter table public.client_briefs
  drop constraint if exists client_briefs_brand_strategy_data_object;

alter table public.client_briefs
  add constraint client_briefs_brand_strategy_data_object
  check (jsonb_typeof(brand_strategy_data) = 'object');
