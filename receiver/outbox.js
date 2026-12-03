function studentOutbox(uid) {
  const phases = ['locating', 'pending', 'active', 'closing', 'finished'];
  const legacyKey = 'campus-safety-sos.student.' + uid;
  const prefix = legacyKey + '.outbox.';
  const selectionKey = legacyKey + '.selected';
  const keyFor = (id) => prefix + id;

  function read(key) {
    const entry = JSON.parse(localStorage.getItem(key));
    return entry && /^[a-f0-9]{32}$/.test(entry.id) && phases.includes(entry.status)
      ? entry
      : null;
  }

  function prefer(entry, stored) {
    if (!stored) return entry;
    if (phases.indexOf(stored.status) > phases.indexOf(entry.status)) return stored;
    if (entry.status === stored.status &&
        (stored.location?.observedAt ?? '') > (entry.location?.observedAt ?? '')) return stored;
    return entry;
  }

  function pending(except = null) {
    const entries = Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .map(read)
      .filter((entry) => entry && entry.id !== except && entry.status !== 'finished');
    entries.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
    return entries[0] ?? null;
  }

  function restore() {
    const legacy = read(legacyKey);
    if (legacy) {
      const key = keyFor(legacy.id);
      localStorage.setItem(key, JSON.stringify(prefer(legacy, read(key))));
      localStorage.removeItem(legacyKey);
    }
    let id;
    try { id = sessionStorage.getItem(selectionKey); } catch { /* Recover from the outbox. */ }
    const selected = id ? read(keyFor(id)) : null;
    if (selected && selected.status !== 'finished') return selected;
    return pending() ?? selected ?? legacy;
  }

  function save(entry) {
    const key = keyFor(entry.id);
    const saved = prefer(entry, read(key));
    localStorage.setItem(key, JSON.stringify(saved));
    try {
      const previousId = sessionStorage.getItem(selectionKey);
      sessionStorage.setItem(selectionKey, saved.id);
      if (previousId && previousId !== saved.id) {
        const previousKey = keyFor(previousId);
        if (read(previousKey)?.status === 'finished') localStorage.removeItem(previousKey);
      }
    } catch {
      // Each unfinished incident stays recoverable even without tab storage.
    }
    return saved;
  }

  return { restore, save, pending, keyFor, latest: (entry) => prefer(entry, read(keyFor(entry.id))) };
}
