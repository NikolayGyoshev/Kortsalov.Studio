import nodemailer from 'nodemailer';
import './config.js';
import './schedule.js';

const schedule = globalThis.StudioSchedule;
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export function smtpSettings(env) {
  if (env.STUDIO_LIVE !== 'true') return null;
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'ANGEL_EMAIL', 'ADMIN_EMAILS', 'SITE_URL']) {
    if (!env[key]?.trim()) throw new Error('Липсва настройка в .env — ' + key);
  }
  const admins = [...new Set(env.ADMIN_EMAILS.toLowerCase().split(',').map(s => s.trim()))];
  const test = env.TEST_EMAIL?.trim().toLowerCase();
  const to = env.ANGEL_EMAIL.trim().toLowerCase();
  if (admins.length > 2 || !admins.includes(to) || (test && !admins.includes(test)) ||
      admins.some(email => !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email))) {
    throw new Error('Провери списъка с администратори и получателите в .env.');
  }
  const url = new URL(env.SITE_URL);
  const localhost = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(test && localhost && url.protocol === 'http:')) {
    throw new Error('За истински резервации е нужен HTTPS адрес в SITE_URL.');
  }
  const port = Number(env.SMTP_PORT);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: true,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true
  });
  return { transport, from: env.MAIL_FROM, to, admins, test, site: url.origin, localhost };
}

export async function send(mail, target, letter, replyTo) {
  const result = await mail.transport.sendMail({
    from: mail.from, to: target, ...(replyTo ? { replyTo: { address: replyTo } } : {}), ...letter
  });
  if (result?.rejected?.length) throw new Error('SMTP отказа получателя.');
}

export function receipt(mail, data, settings, token, event) {
  const cancelled = event === 'cancel';
  const title = cancelled ? 'Часът е отменен' : event === 'move' ? 'Промяна на часа' : data.cal ? 'Часът е потвърден' : 'Заявка за подстригване';
  const date = schedule.dayLabel(data.date);
  const link = (mail.site || 'http://127.0.0.1:3000') + '/#change=' + token;
  const subject = title + ' · ' + date + ' · ' + data.start;
  const rows = schedule.receiptRows(data, settings);
  const note = cancelled ? 'За нов час отвори сайта.' :
    data.cal ? 'Премести или откажи часа си на сайта на Kortsalov Studio. Линковете са лични и важат до началото на часа.' :
    'Ангел ще се свърже с теб за потвърждение. Линкът е личен и важи до началото на часа.';
  const href = cancelled ? mail.site + '/#booking' : link;
  const action = cancelled ? 'Запази нов час' : data.cal ? 'Пренасрочване' : 'Промени часа';
  const cancel = data.cal && !cancelled ? mail.site + '/#cancel=' + token : '';
  const text = [title, '', ...rows, '', note, ...(cancel ? ['Отказ',cancel] : []), action, href].join('\n');
  const html = `<div lang="bg" style="background:#f6f7fa;color:#172339;padding:28px 20px;font:16px/1.6 Arial,sans-serif;max-width:510px;margin:auto;border-radius:20px;overflow-wrap:anywhere">
    <b style="letter-spacing:2px;color:#2b50bd">АК · Kortsalov Studio</b>
    <h1 style="font:normal 30px Georgia,serif">${escape(title)}</h1>
    <div style="background:#e8eefb;padding:16px;border-radius:12px">${rows.map(escape).join('<br>')}</div>
    <p>${escape(note)}</p>
    <a href="${escape(href)}" style="display:inline-block;background:#3058cc;color:white;text-decoration:none;padding:14px 24px;border-radius:40px;font-weight:bold">${action} →</a>
    ${cancel ? `<a href="${escape(cancel)}" style="display:inline-block;padding:14px 20px;color:#90333b;font-weight:bold">Отказ</a>` : ''}
    </div>`;
  return { subject, text, html };
}
