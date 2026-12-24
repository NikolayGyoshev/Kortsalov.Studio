// Public Cal.com endpoints. No account credentials belong in the browser.
globalThis.calCalendar = (() => {
  const schedule = globalThis.StudioSchedule;
  const timeZone = 'Europe/Sofia';
  const event = globalThis.STUDIO.calEvent;
  if (!event) return null;
  const [, username, eventTypeSlug] = new URL(event).pathname.split('/');
  const endpoint = STUDIO.calPreview ? '/preview/' : 'https://api.cal.com/v2/';
  async function load() {
    const now = new Date();
    const today = schedule.localNow(now).slice(0, 10);
    const until = schedule.shift(today, STUDIO.daysAhead - 1);
    const query = new URLSearchParams({ username, eventTypeSlug, timeZone, format: 'range',
      start: schedule.shift(today, -1), end: schedule.shift(until, 1) });
    const response = await fetch(endpoint + 'slots?' + query, {
      headers: { 'cal-api-version': '2024-09-04' }, cache: 'no-store', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('Cal.com');
    const { data } = await response.json();
    const slots = {}, intervals = {};
    for (const entry of Object.values(data).flat().sort((a,b) => Date.parse(a.start) - Date.parse(b.start))) {
      const instant = new Date(entry.start);
      const local = schedule.localNow(instant);
      const [date, time] = local.split(' ');
      if (instant <= now || date < today || date > until || intervals[local]) continue;
      (slots[date] ||= []).push(time);
      intervals[local] = { start: instant.toISOString(), end: schedule.localNow(new Date(entry.end)).slice(11) };
    }
    return { today, until, slots, intervals };
  }
  async function book(data, selected) {
    const key = data.date + ' ' + data.start;
    const fresh = (await load()).intervals[key];
    if (!fresh || fresh.start !== selected?.start || fresh.end !== selected.end) {
      throw Object.assign(new Error('Часът е променен.'), { status: 409 });
    }
    const digits = data.phone.replace(/\D/g, '');
    const phoneNumber = digits.startsWith('00') ? '+' + digits.slice(2) :
      digits.startsWith('0') ? '+359' + digits.slice(1) : '+' + digits;
    const response = await fetch(endpoint + 'bookings', {
      method:'POST', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type':'application/json', 'cal-api-version':'2026-02-25' },
      body: JSON.stringify({ username, eventTypeSlug, start:fresh.start,
        attendee:{ name:data.name, email:data.email, phoneNumber, timeZone, language:'bg' },
        bookingFieldsResponses:{ notes:[data.phone, data.message].filter(Boolean).join('\n') }
      })
    });
    const result = await response.json();
    if (!response.ok) {
      const busy = response.status === 409 || /not available|already booked/i.test(result.error?.message);
      throw Object.assign(new Error('Cal.com не прие заявката. Провери данните и наличните часове.'), { status: busy ? 409 : response.status });
    }
    if (result.status !== 'success' || !result.data?.uid) throw new Error('Липсва потвърждение.');
    return result.data;
  }
  return { load, book };
})();
