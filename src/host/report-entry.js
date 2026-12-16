/** Date and grouping helpers shared by the Host store and browser panel. */

export function localDateKey(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isEntryDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Old drafts may predate entry_date; retain their local creation date when possible. */
export function entryDateOrDefault(value, fallback = localDateKey()) {
  if (isEntryDate(value)) return value;
  if (value !== null && value !== undefined && value !== '') {
    const date = new Date(value);
    if (Number.isFinite(date.valueOf())) return localDateKey(date);
  }
  return fallback;
}

/** Resolve a concrete date through the server's academic-week bounds. */
export function periodForEntryDate(calendar, entryDate, { today = localDateKey(), fallbackPeriod = '' } = {}) {
  if (!isEntryDate(entryDate)) return '';
  const weeks = Array.isArray(calendar?.weeks) ? calendar.weeks : [];
  const match = weeks.find(week => {
    if (!week?.period || !isEntryDate(week.start_date) || !isEntryDate(week.end_date)) return false;
    return week.start_date <= entryDate && entryDate <= week.end_date;
  });
  if (match) return match.period;
  const current = calendar?.current;
  if (current?.period && isEntryDate(current.start_date) && isEntryDate(current.end_date)
      && current.start_date <= entryDate && entryDate <= current.end_date) return current.period;
  // Older servers/calendars did not include bounds. Keep today's cached week usable.
  if (entryDate === today && fallbackPeriod) return fallbackPeriod;
  return '';
}
