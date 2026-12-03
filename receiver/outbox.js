function studentOutbox(uid) {
  const phases = ['locating', 'pending', 'active', 'closing', 'finished'];
  const legacyKey = 'campus-safety-sos.student.' + uid;
  const prefix = legacyKey + '.outbox.';
  const endPrefix = legacyKey + '.end.';
  const finishedPrefix = legacyKey + '.finished.';
  const selectionKey = legacyKey + '.selected';
  const keyFor = (id) => prefix + id;

  function read(key) {
    const value = localStorage.getItem(key);
    try {
      const entry = JSON.parse(value);
      return entry && /^[a-f0-9]{32}$/.test(entry.id) && phases.includes(entry.status)
        ? entry
        : null;
    } catch {
      return null;
    }
  }

  function prefer(entry, stored) {
    if (!stored) return entry;
    const useStored = phases.indexOf(stored.status) > phases.indexOf(entry.status) ||
      (entry.status === stored.status &&
        (stored.location?.observedAt ?? '') > (entry.location?.observedAt ?? ''));
    const latestEntry = useStored ? stored : entry;
    const respondedAt = latestEntry.respondedAt ?? (useStored ? entry.respondedAt : stored.respondedAt);
    return respondedAt && !latestEntry.respondedAt ? { ...latestEntry, respondedAt } : latestEntry;
  }

  function latest(entry) {
    const saved = prefer(entry, read(keyFor(entry.id)));
    if (saved.status !== 'finished' && localStorage.getItem(finishedPrefix + entry.id)) {
      return { ...saved, status: 'finished' };
    }
    if (phases.indexOf(saved.status) < phases.indexOf('closing') && localStorage.getItem(endPrefix + entry.id)) {
      return { ...saved, status: 'closing' };
    }
    return saved;
  }

  function pending(except = null) {
    return [...new Set(Object.keys(localStorage).flatMap((key) => {
      if (key.startsWith(prefix)) return [key.slice(prefix.length)];
      if (key.startsWith(endPrefix)) return [key.slice(endPrefix.length)];
      return [];
    }))]
      .map((id) => latest(read(keyFor(id)) ?? { id, status: 'locating' }))
      .filter((entry) => entry.id !== except && entry.status !== 'finished')
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  }

  function restore() {
    const legacy = read(legacyKey);
    if (legacy) {
      if (!read(keyFor(legacy.id))) localStorage.setItem(keyFor(legacy.id), JSON.stringify(legacy));
      save(legacy, false);
      localStorage.removeItem(legacyKey);
    }
    let id;
    try { id = sessionStorage.getItem(selectionKey); } catch { /* Recover from the outbox. */ }
    const stored = id ? read(keyFor(id)) : null;
    const marker = id && localStorage.getItem(finishedPrefix + id) ? { id, status: 'finished' } : null;
    const selected = stored ? latest(stored) : marker;
    if (selected && selected.status !== 'finished') return selected;
    return pending()[0] ?? selected ?? legacy;
  }

  function save(entry, select = true) {
    const key = keyFor(entry.id);
    const saved = latest(entry);
    if (saved.status === 'finished' || saved.status === 'closing') {
      // Location writes from other tabs cannot undo a request to finish.
      const terminalKey = (saved.status === 'finished' ? finishedPrefix : endPrefix) + entry.id;
      localStorage.setItem(terminalKey, '1');
    } else {
      localStorage.setItem(key, JSON.stringify(saved));
    }
    if (!select) return saved;
    try {
      const previousId = sessionStorage.getItem(selectionKey);
      sessionStorage.setItem(selectionKey, saved.id);
      if (previousId && previousId !== saved.id &&
          localStorage.getItem(finishedPrefix + previousId)) {
        localStorage.removeItem(keyFor(previousId));
        localStorage.removeItem(endPrefix + previousId);
      }
    } catch {
      // Each unfinished incident stays recoverable even without tab storage.
    }
    return saved;
  }

  const owns = (key) => [prefix, endPrefix, finishedPrefix].some((start) => key.startsWith(start));
  return { restore, save, pending, owns, latest };
}
