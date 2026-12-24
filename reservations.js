import { adminAuth, secret, digest } from './admin-auth.js';
import { send, receipt } from './mail.js';

const schedule = globalThis.StudioSchedule;
const unavailable = { status: 409, error: 'Този час вече не е свободен.' };
const invalidLink = { status: 410, error: 'Невалиден или изтекъл линк. Провери последното писмо от салона.' };
const mailError = { status: 502, error: 'Писмото не беше изпратено. Опитай отново след малко.' };

export function reservations(db, mail, now) {
  const authorize = adminAuth(mail, now);
  const columns = db.prepare('PRAGMA table_info(bookings)').all();
  for (const column of ['details', 'tokenHash', 'delivery']) {
    if (!columns.some(item => item.name === column)) db.exec('ALTER TABLE bookings ADD COLUMN ' + column + ' TEXT');
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS bookingToken ON bookings(tokenHash);
    CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY, settings TEXT NOT NULL)`);
  const getSettings = db.prepare('SELECT settings FROM preferences WHERE id=1');
  const setSettings = db.prepare('INSERT OR REPLACE INTO preferences(id,settings) VALUES(1,?)');
  const settings = () => JSON.parse(getSettings.get()?.settings || 'null') || schedule.defaults;
  const add = db.prepare("INSERT INTO bookings(slot,details,tokenHash,delivery) VALUES(?,?,?,'pending')");
  const remove = db.prepare('DELETE FROM bookings WHERE slot=?');
  const lookup = db.prepare('SELECT * FROM bookings WHERE slot=?');
  const byToken = db.prepare('SELECT * FROM bookings WHERE tokenHash=?');
  const future = db.prepare('SELECT slot,details,delivery FROM bookings WHERE slot > ? ORDER BY slot');
  const clean = db.prepare('DELETE FROM bookings WHERE slot < ?');
  const locked = new Set();
  function purge() {
    clean.run(schedule.shift(schedule.localNow(now()).slice(0, 10), -1));
  }
  function upcoming() {
    const time = schedule.localNow(now());
    purge();
    return future.all(time);
  }
  function availability() {
    return { ...schedule.calendar([...upcoming().map(row => row.slot), ...locked], false, now(), settings()),
      testing: Boolean(mail.test) };
  }
  function linkRecord(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const row = byToken.get(digest(token));
    return row && row.slot > schedule.localNow(now()) ? row : null;
  }
  async function notify(kind, data, previous = '') {
    const letter = schedule.letter(kind, data, settings(), previous);
    await send(mail, mail.test || mail.to, letter, data.email);
  }
  async function customerCopy(data, token, kind) {
    try {
      await send(mail, mail.test || data.email, receipt(mail, data, settings(), token, kind));
      return true;
    } catch { return false; }
  }
  async function handle(kind, body, req, res) {
    if (['login', 'verify', 'logout', 'session'].includes(kind) || kind.startsWith('admin-')) {
      const result = await authorize(kind, body, req, res);
      if (result) return result;
    }
    if (kind === 'admin-list') {
      const entries = upcoming().map(row => ({ slot: row.slot, data: JSON.parse(row.details), delivery: row.delivery }));
      return { settings: settings(), entries };
    }
    if (kind === 'admin-settings') {
      const error = schedule.validateSettings(body.settings);
      if (error) return { status: 400, error };
      if (locked.size) return { status: 409, error: 'Обработва се резервация. Опитай пак след малко.' };
      if (body.version && JSON.stringify(settings()) !== body.version)
        return { status: 409, error: 'Графикът се промени. Презареди страницата, за да видиш актуалните часове.' };
      const { hours, special, pauses = {}, address, phone } = body.settings;
      const next = { hours, special, pauses, address: address.trim(), phone: phone.trim() };
      setSettings.run(JSON.stringify(next));
      return { ok: true, settings: next };
    }
    if (kind === 'inspect') {
      const record = linkRecord(body.token);
      return record ? { slot: record.slot } : invalidLink;
    }
    if (kind === 'contact') {
      const { data, error } = schedule.validate('contact', body);
      if (error) return { status: 400, error };
      try { await notify('contact', data); } catch { return mailError; }
      return { ok: true };
    }

    let record, data;
    if (kind === 'booking') {
      const checked = schedule.validate(kind, body);
      if (checked.error) return { status: 400, error: checked.error };
      data = checked.data;
    } else {
      record = kind === 'move' ? linkRecord(body.token) :
        (typeof body.slot === 'string' && body.slot > schedule.localNow(now()) ? lookup.get(body.slot) : null);
      if (!record || record.slot !== body.slot) return invalidLink;
      if (locked.has(record.slot)) return unavailable;
      data = JSON.parse(record.details);
      if (!data && kind !== 'admin-cancel') return invalidLink;
    }
    const old = record?.slot || '';
    const moving = kind === 'move' || kind === 'admin-move';
    const cancel = kind === 'admin-cancel';
    const resend = kind === 'admin-receipt';
    if (moving) {
      const checked = schedule.validate('booking', { ...data, date: body.date, start: body.start });
      if (checked.error) return { status: 400, error: checked.error };
      data = checked.data;
    }
    const slot = cancel || resend ? old : data.date + ' ' + data.start;
    if (!cancel && !resend && !availability().slots[data.date]?.includes(data.start)) return unavailable;
    // Един Node процес пази и двата часа, докато пощата приема известието.
    // След успешно известие преместването в SQLite е атомарно.
    locked.add(slot);
    if (old) locked.add(old);
    try {
      const token = kind === 'move' ? body.token : secret();
      if (!resend && data) {
        try { await notify(cancel ? 'cancel' : 'booking', data, moving ? old : ''); }
        catch { return mailError; }
      }
      if (!resend) {
        db.exec('BEGIN IMMEDIATE');
        try {
          if (old) remove.run(old);
          if (!cancel) add.run(slot, JSON.stringify(data), digest(token));
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      const sent = !data || await customerCopy(data, token, cancel ? 'cancel' : moving ? 'move' : 'booking');
      if (!cancel) {
        if (resend && sent) db.prepare('UPDATE bookings SET tokenHash=? WHERE slot=?').run(digest(token), slot);
        db.prepare('UPDATE bookings SET delivery=? WHERE slot=?').run(sent ? 'sent' : 'failed', slot);
      }
      return { ok: true, receipt: sent };
    } finally {
      locked.delete(slot);
      if (old) locked.delete(old);
    }
  }
  return { availability, handle, purge };
}
