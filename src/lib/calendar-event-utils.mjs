export function deduplicateCalendarEvents(events) {
  const seenIds = new Set();
  const uniqueEvents = [];
  let duplicateCount = 0;

  for (const event of events) {
    if (seenIds.has(event.id)) {
      duplicateCount++;
      continue;
    }

    seenIds.add(event.id);
    uniqueEvents.push(event);
  }

  return { events: uniqueEvents, duplicateCount };
}
