
CREATE OR REPLACE FUNCTION public.assign_client_package(
  p_client_id uuid,
  p_package_id uuid,
  p_start_date date,
  p_end_date date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  selected_package public.packages%ROWTYPE;
  assignment_id uuid;
BEGIN
  -- Authentication
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'authenticated_actor_required';
  END IF;

  -- Active agency membership
  IF NOT COALESCE(
    public.is_active_agency_member(),
    false
  ) THEN
    RAISE EXCEPTION 'active_member_required';
  END IF;

  -- Validate assignment period
  IF p_client_id IS NULL
    OR p_package_id IS NULL
    OR p_start_date IS NULL
    OR (
      p_end_date IS NOT NULL
      AND p_end_date < p_start_date
    )
  THEN
    RAISE EXCEPTION 'invalid_package_assignment_period';
  END IF;

  -- Lock client to serialize assignments
  PERFORM 1
  FROM public.clients
  WHERE id = p_client_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'client_not_found';
  END IF;

  -- Lock and validate selected package
  SELECT *
  INTO selected_package
  FROM public.packages
  WHERE id = p_package_id
    AND status = 'active'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'active_package_not_found';
  END IF;

  -- Reject overlapping active or paused assignments
  IF EXISTS (
    SELECT 1
    FROM public.client_packages
    WHERE client_id = p_client_id
      AND status IN ('active', 'paused')
      AND start_date <= COALESCE(
        p_end_date,
        'infinity'::date
      )
      AND COALESCE(
        end_date,
        'infinity'::date
      ) >= p_start_date
  ) THEN
    RAISE EXCEPTION 'client_package_period_overlap';
  END IF;

  -- Create assignment with package snapshots
  INSERT INTO public.client_packages (
    client_id,
    package_id,
    start_date,
    end_date,
    package_name_snapshot,
    package_description_snapshot,
    package_price_snapshot,
    status,
    created_by
  )
  VALUES (
    p_client_id,
    selected_package.id,
    p_start_date,
    p_end_date,
    selected_package.package_name,
    selected_package.description,
    selected_package.base_price,
    'active',
    (SELECT auth.uid())
  )
  RETURNING id INTO assignment_id;

  -- Copy quotas atomically
  INSERT INTO public.client_package_quotas (
    client_package_id,
    content_type,
    quota
  )
  SELECT
    assignment_id,
    content_type,
    quota
  FROM public.package_content_quotas
  WHERE package_id = selected_package.id;

  RETURN assignment_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.assign_client_package(uuid, uuid, date, date)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.assign_client_package(uuid, uuid, date, date)
  TO authenticated;

COMMENT ON FUNCTION public.assign_client_package(uuid, uuid, date, date)
IS 'Assigns an active package to a client, rejecting overlapping active or paused assignment periods.';