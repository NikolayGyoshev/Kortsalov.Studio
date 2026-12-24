import { randomBytes, randomInt, createHash } from 'node:crypto';
import { send } from './mail.js';

export const secret = () => randomBytes(32).toString('hex');
export const digest = value => createHash('sha256').update(value).digest('hex');

export function adminAuth(mail, now) {
  const challenges = new Map();
  const sessions = new Map();
  const cookie = (key, age) => 'ak_admin=' + key + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
    age + (mail.localhost ? '' : '; Secure');
  return async (kind, body, req, res) => {
    const time = now().getTime();
    for (const [hash, entry] of sessions) if (entry.expires <= time) sessions.delete(hash);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const allowed = mail.admins?.includes(email);
    if (kind === 'login') {
      const current = challenges.get(email);
      if (allowed && (!current || current.sent + 60000 <= time)) {
        const code = String(randomInt(10000000, 100000000));
        challenges.set(email, { code: digest(code), expires: time + 600000, sent: time, attempts: 5 });
        try {
          // Кодът винаги се изпраща само до собственика на разрешения адрес.
          await send(mail, email, {
            subject: 'Код за вход · Kortsalov Studio',
            text: 'Твоят еднократен код за управление е ' + code +
              '. Важи 10 минути. Не го споделяй. Ако не си поискал код, игнорирай писмото.'
          });
        } catch { challenges.delete(email); return { status: 502, error: 'Грешка при изпращане на кода.' }; }
      }
      return { ok: true };
    }
    const key = /(?:^|;\s*)ak_admin=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (kind === 'verify') {
      const entry = challenges.get(email);
      if (!allowed || !entry || entry.expires <= time || entry.attempts-- <= 0 ||
          typeof body.code !== 'string' || entry.code !== digest(body.code)) {
        return { status: 401, error: 'Грешен или изтекъл код. Поискай нов код при нужда.' };
      }
      challenges.delete(email);
      const session = secret();
      sessions.set(digest(session), { email, expires: time + 8 * 3600000 });
      res.setHeader('Set-Cookie', cookie(session, 8 * 3600));
      return { ok: true };
    }
    if (kind === 'logout') {
      if (key) sessions.delete(digest(key));
      res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    }
    const active = Boolean(key && sessions.has(digest(key)));
    if (kind === 'session') return { active };
    if (!active) return { status: 401, error: 'Влез отново с имейл код.' };
    return null;
  };
}
