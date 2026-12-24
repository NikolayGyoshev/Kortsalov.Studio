import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { resolve } from 'node:path';
import { smtpSettings } from '../mail.js';
import { studioServer } from '../server.js';

async function startTest() {
  const env = process.env;
  if (!env.TEST_EMAIL || env.SMTP_USER !== env.TEST_EMAIL || env.MAIL_FROM !== env.TEST_EMAIL ||
      env.SMTP_HOST !== 'smtp.gmail.com' || env.SMTP_PORT !== '465' ||
      env.SITE_URL !== 'http://127.0.0.1:3000') {
    console.log('Провери тестовите настройки за Gmail в .env. Пробата е спряна.');
    return;
  }
  console.log('Проба на сайта с Gmail · ' + env.TEST_EMAIL);
  console.log('Заявките и разписките ще идват само на тестовия адрес.');
  console.log('Линковете за вход се изпращат само до съответния администратор.');
  console.log('Създай парола за приложение в https://myaccount.google.com/apppasswords');
  console.log('Въведи я тук и натисни Enter. Текстът е скрит. Не използвай основната си парола.');
  if (!process.stdin.isTTY) return;
  const quiet = new Writable({ write(chunk, encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output: quiet, terminal: true, historySize: 0 });
  input.on('SIGINT', () => process.exit(0));
  const password = (await input.question('')).replace(/\s/g, '');
  input.close();
  if (!/^[a-zA-Z0-9]{16}$/.test(password)) {
    console.log('Очакват се 16 знака. Не е правен опит за свързване.');
    return;
  }
  const mail = smtpSettings({ ...env, STUDIO_LIVE: 'true', SMTP_PASS: password });
  console.log('Проверявам връзката с Gmail…');
  try { await mail.transport.verify(); }
  catch { console.log('Gmail не потвърди връзката. Провери достъпа до интернет и паролата за приложение.'); return; }
  const server = studioServer({ mail, localPreview: true, filename: resolve(import.meta.dirname, '../data/test.sqlite') });
  server.on('error', () => console.log('Порт 3000 не е достъпен. Затвори другия локален сървър и опитай пак.'));
  server.listen(3000, '127.0.0.1', () => {
    console.log('Готово. Отвори ' + mail.site + ' в браузъра на този компютър и направи пробна резервация.');
    console.log('Остави прозореца отворен, докато тестваш. За спиране натисни Ctrl+C.');
  });
}
startTest().catch(() => { console.log('Неуспешна проба. Провери .env и инсталацията на сайта.'); process.exitCode = 1; });
