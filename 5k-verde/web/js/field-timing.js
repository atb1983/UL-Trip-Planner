export function arrivalSplitSeconds(timeSeconds, previousTimeSeconds) {
  const total = Math.max(0, Number(timeSeconds) || 0);
  const previous = Math.max(0, Number(previousTimeSeconds) || 0);
  return Math.max(0, total - previous);
}

export function linkArrivalToRunner(finishers, runnerId, tokenCode = '') {
  const list = Array.isArray(finishers) ? finishers.slice() : [];
  const cleanId = String(runnerId || '').trim();
  if (!cleanId) return { finishers: list, assigned: null };
  const index = list.findIndex((f) => f && !String(f.runnerId || '').trim());
  if (index === -1) return { finishers: list, assigned: null };
  const target = {
    ...list[index],
    runnerId: cleanId,
    tokenCode: String(tokenCode || list[index].tokenCode || ''),
    isUnknown: false,
  };
  list[index] = target;
  return {
    finishers: list,
    assigned: {
      position: target.position,
      timeSeconds: target.timeSeconds,
      splitSeconds: arrivalSplitSeconds(target.timeSeconds, list[index - 1]?.timeSeconds),
    },
  };
}
