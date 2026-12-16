// Pure helpers for the event results table (search, sort, live updates).
export function filterAndSortFinishers(finishers, { query = '', sort = 'position' } = {}) {
  const list = Array.isArray(finishers) ? finishers.slice() : [];
  const q = String(query || '').trim().toLowerCase();
  const filtered = q
    ? list.filter((f) => [f.displayName, f.runnerId, f.club]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)))
    : list;

  const byPosition = (a, b) => (Number(a.position) || 0) - (Number(b.position) || 0);
  const comparators = {
    position: byPosition,
    time: (a, b) => (Number(a.timeSeconds) || 0) - (Number(b.timeSeconds) || 0) || byPosition(a, b),
    ageGrade: (a, b) => (Number(b.ageGrade) || 0) - (Number(a.ageGrade) || 0) || byPosition(a, b),
    genderPosition: (a, b) => (Number(a.genderPosition) || 0) - (Number(b.genderPosition) || 0) || byPosition(a, b),
  };
  return filtered.sort(comparators[sort] || byPosition);
}
