// Един и същ календар за страницата на клиента и страницата на салона.
globalThis.studioClient = (() => {
  const schedule = globalThis.StudioSchedule;
  const storageKey = 'ak-studio-demo-v1';
  const settingsKey = 'ak-demo-settings';
  const detailsKey = 'ak-demo-session';
  const reviewKey = 'ak-demo-reviews';
  const demoReviews = () => read(reviewKey, []);
  const read = (key, fallback, session = false) => {
    try { return JSON.parse((session ? sessionStorage : localStorage).getItem(key)) ?? fallback; }
    catch { return fallback; }
  };
  const write = (key, value, session = false) => {
    try { (session ? sessionStorage : localStorage).setItem(key, JSON.stringify(value)); } catch {}
  };
  let local = location.protocol === 'file:' || document.body.hasAttribute('data-demo');
  let demo;
  let reservations = [];
  let details = {};
  let settings = schedule.defaults;
  function loadDemo() {
    reservations = read(storageKey, reservations);
    if (!Array.isArray(reservations)) reservations = [];
    details = read(detailsKey, details, true);
    const saved = read(settingsKey, settings);
    settings = schedule.validateSettings(saved) ? schedule.defaults : saved;
  }
  function saveDemo() {
    write(storageKey, reservations);
    write(detailsKey, details, true);
  }
  function reset() {
    if (!demo) return;
    reservations = [];
    details = {};
    settings = schedule.defaults;
    saveDemo();
    write(settingsKey, settings);
  }
  function calendar() {
    return schedule.calendar(reservations, true, new Date(), settings);
  }
  function problem(message, status) {
    throw Object.assign(new Error(message), { status });
  }
  function demoAction(kind, body) {
    loadDemo();
    if (kind === 'review' || kind === 'admin-review') {
      let rows = demoReviews();
      if (kind === 'review') rows.unshift({ ...body, id:Date.now(), published:false });
      else if (body.action === 'delete') rows = rows.filter(r => r.id !== body.id);
      else rows.forEach(r => { if (r.id === body.id) r.published = true; });
      try { localStorage.setItem(reviewKey, JSON.stringify(rows)); }
      catch { problem('Браузърът не позволява локално запазване.', 400); }
      return { ok:true };
    }
    if (kind === 'admin-list') {
      const entries = reservations.filter(slot => slot > schedule.localNow(new Date())).sort()
        .map(slot => ({ slot, data: details[slot] }));
      return { entries, settings, reviews:demoReviews() };
    }
    if (kind === 'admin-settings') {
      if (body.version && body.version !== JSON.stringify(settings)) problem('Графикът се промени. Презареди страницата.', 409);
      settings = body.settings;
      write(settingsKey, settings);
      return { settings };
    }
    if (kind === 'admin-cancel') {
      reservations = reservations.filter(slot => slot !== body.slot);
      delete details[body.slot];
      saveDemo();
      return { ok: true };
    }
    if (kind === 'booking' || kind === 'admin-move' || kind === 'move') {
      const next = body.date + ' ' + body.start;
      if (!calendar().slots[body.date]?.includes(body.start) || (kind !== 'booking' && !reservations.includes(body.slot))) {
        problem('Този час вече не е свободен. Избери друг час.', 409);
      }
      if (kind === 'booking') {
        reservations.push(next);
        details[next] = body;
      } else {
        reservations = reservations.map(slot => slot === body.slot ? next : slot);
        if (details[body.slot]) details[next] = { ...details[body.slot], date: body.date, start: body.start };
        delete details[body.slot];
      }
      saveDemo();
      return { ok: true };
    }
    if (kind === 'contact') return { ok: true };
    problem('Личният линк работи на сайта, от който е направена резервацията.', 410);
  }
  async function api(kind, body = {}) {
    if (demo) return demoAction(kind, body);
    const response = await fetch('/api/' + kind, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) problem(result.error || 'Опитай отново.', response.status);
    return result;
  }
  async function getAvailability() {
    if (!local) {
      const response = await fetch('/api/availability', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (demo === undefined && (response.status === 404 || response.headers.get('content-type')?.includes('text/html'))) {
        local = true;
      } else {
        if (!response.ok) throw new Error('Графикът временно не е достъпен.');
        const result = await response.json();
        if (demo !== undefined && result.demo !== demo) throw new Error('Режимът на сайта се промени. Презареди страницата.');
        demo = result.demo;
        if (!demo) return result;
      }
    }
    demo = true;
    loadDemo();
    return { ...calendar(), reviews:demoReviews().filter(r => r.published).slice(0,6) };
  }
  return { api, getAvailability, reset, storageKey, settingsKey, reviewKey,
    changed: () => reservations.length > 0 || JSON.stringify(settings) !== JSON.stringify(schedule.defaults) };
})();
