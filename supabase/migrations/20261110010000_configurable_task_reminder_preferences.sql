-- Allow members to choose supported offsets already handled by the reminder
-- event scheduler. Existing [3,1,0] values remain valid and unchanged.
alter table public.task_notification_preferences
  drop constraint if exists task_notification_preferences_reminder_offsets_days_check;

alter table public.task_notification_preferences
  add constraint task_notification_preferences_reminder_offsets_days_check
  check (
    cardinality(reminder_offsets_days) <= 4
    and coalesce(array_ndims(reminder_offsets_days), 1) = 1
    and reminder_offsets_days <@ array[7, 3, 1, 0]::integer[]
  );
