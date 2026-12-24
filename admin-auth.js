import { randomBytes, createHash } from 'node:crypto';
import { send } from './mail.js';

export const secret = () => randomBytes(32).toString('hex');
export const digest = value => createHash('sha256').update(value).digest('hex');

export function adminAuth(mail, now, db) {
  const challenges = new Map();
  db.exec('CREATE TABLE IF NOT EXISTS admin_sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL)');
  const remove = db.prepare('DELETE FROM admin_sessions WHERE hash=?');
  const expire = db.prepare('DELETE FROM admin_sessions WHERE expires<=?');
  const save = db.prepare('INSERT INTO admin_sessions(hash,email,expires) VALUES(?,?,?)');
  const lookup = db.prepare('SELECT email FROM admin_sessions WHERE hash=? AND expires>?');
  const cookie = (key, age) => 'ak_admin=' + key + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    age + (mail.localhost ? '' : '; Secure');
  return async (kind, body, req, res) => {
    const time = now().getTime();
    if (kind === 'login') {
      const email = body.account === 'angel' ? mail.to :
        body.account === 'owner' ? mail.admins?.find(address => address !== mail.to) :
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const allowed = email && mail.admins?.includes(email);
      const current = challenges.get(email);
      if (allowed && (!current || current.expires <= time)) {
        const token = secret();
        const link = mail.site + '/#entry=' + token;
        const challenge = { hash:digest(token), expires:time + 600000 };
        challenges.set(email, challenge);
        try {
          await send(mail, email, {
            subject: 'Личен вход · Kortsalov Studio',
            text: 'Линкът важи еднократно за 10 минути. Не го споделяй. Ако не си го поискал, игнорирай писмото.\n\n' + link
          });
        } catch {
          if (challenges.get(email) === challenge) challenges.delete(email);
          console.error('Неуспешна доставка на писмо за вход.');
        }
      }
      return { ok: true };
    }
    const key = /(?:^|;\s*)ak_admin=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (kind === 'verify') {
      const hash = typeof body.token === 'string' && /^[a-f0-9]{64}$/.test(body.token) && digest(body.token);
      const owner = mail.admins?.find(address => challenges.get(address)?.hash === hash);
      if (!owner || challenges.get(owner).expires <= time) {
        return { status: 401, error: 'Линкът е невалиден или е изтекъл.' };
      }
      challenges.delete(owner);
      expire.run(time);
      if (key) remove.run(digest(key));
      const session = secret();
      const age = body.remember === true ? 30 * 86400 : 8 * 3600;
      save.run(digest(session), owner, time + age * 1000);
      res.setHeader('Set-Cookie', cookie(session, age));
      return { ok: true };
    }
    if (kind === 'logout') {
      if (key) remove.run(digest(key));
      res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    }
    const active = Boolean(key && mail.admins?.includes(lookup.get(digest(key),time)?.email));
    if (kind === 'session') return { active };
    if (!active) return { status: 401, error: 'Потвърди отново достъпа си от началната страница.' };
    return null;
  };
}
