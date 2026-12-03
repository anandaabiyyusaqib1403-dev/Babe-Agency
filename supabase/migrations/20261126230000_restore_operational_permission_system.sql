SELECT
  to_regclass('public.workspace_operational_permission_grants')
    AS permission_grants_table,
  to_regprocedure('public.has_workspace_operational_permission(text)')
    AS permission_check,
  to_regprocedure('public.can_manage_operational_archives()')
    AS archive_check,
  to_regprocedure(
    'public.grant_workspace_operational_permission(uuid,text,text)'
  ) AS grant_function,
  to_regprocedure(
    'public.revoke_workspace_operational_permission(uuid,text,text)'
  ) AS revoke_function;