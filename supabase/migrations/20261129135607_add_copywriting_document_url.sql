
alter table public.content_creative_briefs
add column if not exists copywriting_document_url text not null default '';

comment on column public.content_creative_briefs.copywriting_document_url
is 'Google Docs URL for the content copywriting document';