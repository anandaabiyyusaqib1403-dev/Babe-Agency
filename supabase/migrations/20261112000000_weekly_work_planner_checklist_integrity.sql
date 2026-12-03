do $$
begin
  if exists (
    select 1
      from public.work_task_checklists
     group by task_id, lower(btrim(title))
    having count(*) > 1
  ) then
    raise exception 'Duplicate checklist titles exist; review and resolve them before applying the checklist integrity migration.';
  end if;
end;
$$;

create unique index if not exists work_task_checklists_task_title_unique
  on public.work_task_checklists (task_id, lower(btrim(title)));
