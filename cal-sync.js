import { createHmac, timingSafeEqual } from 'node:crypto';
import { digest, secret } from './admin-auth.js';
import { receipt, send } from './mail.js';

const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const invalid = { status:410, error:'Този линк вече не е активен. Използвай последния имейл от студиото.' };
const conflict = { status:409, error:'Часът вече не е свободен. Избери друг час.' };
const unavailable = { status:502, error:'Няма потвърждение от Cal.com. Провери резервацията преди повторен опит.' };
const validUid = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(uid);

export function calSettings(env) {
  if (env.CAL_SYNC !== 'true') return null;
  const options = { key:env.CAL_API_KEY?.trim(), signingKey:env.CAL_WEBHOOK_SECRET?.trim(),
    eventId:Number(env.CAL_EVENT_TYPE_ID), scheduleId:Number(env.CAL_SCHEDULE_ID) };
  if (!options.key || !(options.signingKey?.length >= 32) ||
      ![options.eventId,options.scheduleId].every(id => Number.isSafeInteger(id) && id > 0))
    throw new Error('Провери CAL_API_KEY, CAL_WEBHOOK_SECRET, CAL_EVENT_TYPE_ID и CAL_SCHEDULE_ID.');
  return options;
}

function intervals(date, settings) {
  const s = globalThis.StudioSchedule;
  const period = s.periodFor(date,settings);
  let ranges = period ? [[period[0]*60,period[1]*60]] : [];
  for (const time of settings.pauses?.[date] || []) {
    const from = +time.slice(0,2)*60 + +time.slice(3);
    const to = from + globalThis.STUDIO.minutes;
    ranges = ranges.flatMap(([a,b]) => [[a,Math.min(b,from)],[Math.max(a,to),b]])
      .filter(([a,b]) => b>a);
  }
  if (!ranges.length) ranges.push([0,0]);
  return ranges.map(([a,b]) => ({date,startTime:s.time(a),endTime:s.time(b)}));
}

export function calSync(db, mail, now, settings, event, options) {
  const s = globalThis.StudioSchedule;
  const { key, signingKey, eventId, scheduleId, request = fetch } = options;
  const [,username,slug] = new URL(event).pathname.split('/');
  const stamp = date => s.localNow(new Date(date));
  const today = () => stamp(now()).slice(0,10);
  async function call(path, version, method='GET', body, auth=true) {
    const headers = { 'cal-api-version':version };
    if (auth) headers.Authorization = 'Bearer ' + key;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await request('https://api.cal.com/v2/'+path, {
      method,headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(12000)
    });
    const result = await res.json();
    if (!res.ok || result.status !== 'success' || !result.data)
      throw Object.assign(new Error('Cal.com'),{status:res.status});
    return result.data;
  }
  async function syncHours(before, next, force) {
    const different = field => JSON.stringify(before[field]) !== JSON.stringify(next[field]);
    const weekly = force || different('hours');
    if (!weekly && !different('special') && !different('pauses')) return;
    const [service, remote] = await Promise.all([
      call('event-types/'+eventId,'2026-06-12'), call('schedules/'+scheduleId,'2024-06-11')
    ]);
    if (service.id !== eventId || service.slug !== slug || service.scheduleId !== scheduleId ||
        remote.id !== scheduleId || remote.timeZone !== 'Europe/Sofia')
      return 'Провери услугата, свързания график и часовата зона Europe/Sofia в Cal.com.';
    const dates = new Set([before.special,before.pauses,next.special,next.pauses]
      .flatMap(map => Object.keys(map || {})).filter(date => date >= today()));
    const managed = [...dates].filter(date => weekly ||
      JSON.stringify([before.special[date],before.pauses?.[date]]) !== JSON.stringify([next.special[date],next.pauses?.[date]]));
    const patch = {};
    if (weekly) patch.availability = next.hours.flatMap((period,i) => period ?
      [{days:[days[i]],startTime:s.time(period[0]*60),endTime:s.time(period[1]*60)}] : []);
    if (managed.length) {
      if (!Array.isArray(remote.overrides)) return 'Cal.com не върна списък с изключенията за датите.';
      patch.overrides = remote.overrides.filter(o => !managed.includes(o.date.slice(0,10)));
      for (const date of managed) {
        if (Object.hasOwn(next.special,date) || next.pauses?.[date]?.length)
          patch.overrides.push(...intervals(date,next));
      }
    }
    if (Object.keys(patch).length) await call('schedules/'+scheduleId,'2024-06-11','PATCH',patch);
  }

  db.exec(`CREATE TABLE IF NOT EXISTS cal_visits (
    uid TEXT PRIMARY KEY, slot TEXT NOT NULL, finish TEXT NOT NULL, details TEXT,
    tokenHash TEXT UNIQUE, state TEXT NOT NULL, delivered INTEGER DEFAULT 0)`);
  const lookup = db.prepare('SELECT * FROM cal_visits WHERE uid=?');
  const retire = db.prepare("UPDATE cal_visits SET tokenHash=NULL,state='inactive',details=NULL WHERE uid=?");
  const busy = new Map(), moving = new Set();
  const getBooking = uid => call('bookings/'+uid,'2026-02-25');
  function record(booking) {
    const guest = booking.attendees?.[0];
    if (!guest?.email || !booking.start || !booking.end) throw new Error('Incomplete booking');
    const slot = stamp(booking.start);
    return { date:slot.slice(0,10),start:slot.slice(11), end:stamp(booking.end).slice(11),
      duration:Math.round((Date.parse(booking.end)-Date.parse(booking.start))/60000),
      name:guest.name || '', email:guest.email, phone:guest.phoneNumber || '—',
      message:booking.bookingFieldsResponses?.notes || '', cal:true };
  }
  async function processVisit(uid) {
    const current = lookup.get(uid);
    if (current?.state === 'inactive' || current?.delivered) return;
    const booking = await getBooking(uid);
    if (booking.uid !== uid || booking.eventTypeId !== eventId) return;
    if (booking.rescheduledToUid || ['cancelled','rejected'].includes(booking.status)) {
      retire.run(uid);
      return;
    }
    if (booking.status !== 'accepted' || Date.parse(booking.start) <= now().getTime()) return;
    if (validUid(booking.rescheduledFromUid)) retire.run(booking.rescheduledFromUid);
    if (lookup.get(uid)?.state === 'inactive') return;
    const data = record(booking);
    const token = 'cal-' + secret();
    db.prepare(`INSERT OR REPLACE INTO cal_visits(uid,slot,finish,details,tokenHash,state)
      VALUES(?,?,?,?,?,'active')`).run(uid,data.date+' '+data.start,data.end,JSON.stringify(data),digest(token));
    await send(mail,mail.test || data.email,receipt(mail,data,settings(),token,booking.rescheduledFromUid ? 'move' : 'booking'));
    db.prepare('UPDATE cal_visits SET delivered=1 WHERE uid=?').run(uid);
  }
  function visit(uid) {
    if (!busy.has(uid)) busy.set(uid,processVisit(uid).finally(() => busy.delete(uid)));
    return busy.get(uid);
  }
  async function webhook(raw,signature) {
    const expected = createHmac('sha256',signingKey).update(raw).digest();
    if (!/^[\da-f]{64}$/i.test(signature || '') || !timingSafeEqual(expected,Buffer.from(signature,'hex')))
      return { status:401,error:'Невалиден подпис.' };
    let message;
    try { message=JSON.parse(raw.toString('utf8')); } catch { return {status:400}; }
    const {triggerEvent,payload} = message || {};
    if (!['BOOKING_CREATED','BOOKING_CONFIRMED','BOOKING_RESCHEDULED','BOOKING_CANCELLED','BOOKING_REJECTED'].includes(triggerEvent))
      return {ok:true};
    if (!validUid(payload?.uid)) return {status:400};
    if (payload.eventTypeId && Number(payload.eventTypeId) !== eventId) return {ok:true};
    try {
      if (['BOOKING_CANCELLED','BOOKING_REJECTED'].includes(triggerEvent)) {
        db.prepare("INSERT OR IGNORE INTO cal_visits(uid,slot,finish,state) VALUES(?,?,?,'inactive')")
          .run(payload.uid,payload.startTime && Number.isFinite(Date.parse(payload.startTime)) ? stamp(payload.startTime) : today(),'');
        retire.run(payload.uid);
      } else await visit(payload.uid);
      return {ok:true};
    } catch { return {status:503,error:'Неуспешна обработка. Повтори доставката.'}; }
  }
  async function change(kind,body) {
    const row = db.prepare("SELECT * FROM cal_visits WHERE tokenHash=? AND state='active'").get(digest(body.token));
    if (!row || row.slot <= stamp(now())) return invalid;
    if (kind === 'inspect') return {slot:row.slot,end:row.finish,cal:true};
    if (moving.has(row.uid)) return {status:409,error:'Вече се обработва промяна на този час.'};
    moving.add(row.uid);
    try {
      if (body.slot !== row.slot) return invalid;
      const original = await getBooking(row.uid);
      if (original.uid !== row.uid || original.status !== 'accepted' || original.eventTypeId !== eventId ||
          original.rescheduledToUid || stamp(original.start) !== row.slot ||
          lookup.get(row.uid)?.tokenHash !== row.tokenHash) return invalid;
      if (kind === 'cancel') {
        const result = await call('bookings/'+row.uid+'/cancel','2026-02-25','POST',
          {cancellationReason:'Отказ от клиента през сайта на Kortsalov Studio'},false);
        if (result.uid !== row.uid || result.status !== 'cancelled') return unavailable;
        retire.run(row.uid);
        return {cancelled:true};
      }
      const {date,start} = body;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d\d:\d\d$/.test(start) ||
          date < today() || date >= s.shift(today(),globalThis.STUDIO.daysAhead)) return conflict;
      const query = new URLSearchParams({username,eventTypeSlug:slug,timeZone:'Europe/Sofia',
        format:'range',start:s.shift(date,-1),end:s.shift(date,1)});
      const slots = await call('slots?'+query,'2024-09-04','GET',undefined,false);
      const slot = Object.values(slots).flat().find(item => stamp(item.start) === date+' '+start &&
        Date.parse(item.start) > now().getTime() && item.end && stamp(item.end).slice(11) === body.end);
      if (!slot) return conflict;
      if (lookup.get(row.uid)?.tokenHash !== row.tokenHash) return invalid;
      // Use attendee permissions, never the owner's override privileges.
      const result = await call('bookings/'+row.uid+'/reschedule','2026-02-25','POST',
        {start:new Date(slot.start).toISOString()},false);
      if (!validUid(result.uid) || result.uid === row.uid) return unavailable;
      retire.run(row.uid);
      if (result.status !== 'accepted') return {pending:true};
      try { await visit(result.uid); } catch { return {receipt:false}; }
      return {receipt:Boolean(lookup.get(result.uid)?.delivered)};
    } catch (error) { return kind === 'move' && error.status === 409 ? conflict : unavailable; }
    finally { moving.delete(row.uid); }
  }
  function entries() {
    return db.prepare("SELECT * FROM cal_visits WHERE state='active' AND slot>?").all(stamp(now()))
      .map(row => ({slot:row.slot,data:JSON.parse(row.details),cal:true,delivery:row.delivered?'sent':'failed'}));
  }
  return {syncHours,change,webhook,entries,purge:() => db.prepare('DELETE FROM cal_visits WHERE slot<?').run(s.shift(today(),-1))};
}
