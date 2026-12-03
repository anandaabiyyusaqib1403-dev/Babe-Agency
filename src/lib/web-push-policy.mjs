export function isPushDeliveryEnabled(preferences, category, priority) {
  if (!preferences?.push_enabled) return false;

  const categoryEnabled = {
    task: [preferences.task_assignment, preferences.task_status_updates, preferences.collaborator_updates, preferences.deadline_reminders].some(Boolean),
    approval: preferences.approval_updates,
    invoice: preferences.category_invoice,
    purchase_order: preferences.category_purchase_order,
    sales: preferences.category_sales,
    inventory: preferences.category_inventory,
    system: preferences.category_system,
    announcement: preferences.category_announcements,
  }[category];
  if (categoryEnabled !== true) return false;

  const priorityEnabled = {
    high: preferences.push_high_priority,
    normal: preferences.push_normal_priority,
    low: preferences.push_low_priority,
  }[priority];
  return priorityEnabled === true;
}
