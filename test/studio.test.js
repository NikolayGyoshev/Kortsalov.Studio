import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import nodemailer from 'nodemailer';
import { studioServer } from '../server.js';

const now = () => new Date('2027-01-04T08:30:00Z'); // Понеделник, 10:30 в София
const schedule = globalThis.StudioSchedule;
const customer = {
  date: '2027-01-04', start: '11:00', name: 'Иван Петров', email: 'ivan@example.com',
  phone: '+359000000000', message: 'Късо подстригване'
};

async function setup(t, sendMail, options = {}, clock = now) {
  const mail = sendMail ? {
    transport: { sendMail }, from: 'studio@example.org', to: 'angel@example.org',
    site: 'https://salon.example.org', admins: ['angel@example.org', 'owner@example.org'], ...options
  } : null;
  const server = studioServer({ mail, filename: ':memory:', now:clock });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: (path, cookie = '') => fetch(base + path, {headers:{cookie}}),
    post: (kind = 'booking', data = customer, cookie = '') => fetch(base + '/api/' + kind, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(data)
    })
  };
}

test('Български час, работни дни, интервали и заети часове', () => {
  const { slots, today } = schedule.calendar(['2027-01-04 12:00'], false, now());
  assert.equal(today, '2027-01-04');
  assert.deepEqual(slots[today].slice(0, 2), ['11:00', '13:00']);
  assert.equal(slots[today].at(-1), '18:00');
  assert.equal(slots['2027-01-09'].at(-1), '15:00');
  assert.equal(slots['2027-01-10'], undefined);
  assert.equal(schedule.range('12:00'), '12:00 – 13:00');
  assert.equal(schedule.calendar([], false, new Date('2027-06-30T21:15:00Z')).today, '2027-07-01');
});

test('Демо режимът не приема реални съобщения и не сервира лични настройки', async t => {
  const { get, post } = await setup(t);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/assets/ak.svg')).status, 200);
  assert.equal((await get('/.env')).status, 404);
  assert.equal((await get('/server.js')).status, 404);
  assert.equal((await (await get('/api/availability')).json()).demo, true);
  assert.equal((await post()).status, 503);
  assert.equal((await post('contact')).status, 503);
});

test('Публичният сървър не връща снимки извън одобрения списък или вътрешния график', async t => {
  const { get } = await setup(t);
  const catalog = await (await get('/config.js')).text();
  for (const photo of globalThis.STUDIO.photos) {
    const listed = globalThis.STUDIO.publishedPhotos.includes(photo.src.split('/').pop());
    assert.equal(catalog.includes(photo.src), listed);
    assert.equal((await get('/' + photo.src)).status, listed ? 200 : 404);
  }
  assert.equal((await get('/Angel-demo.html')).status, 404);
  assert.equal((await get('/docs/gallery.png')).status, 404);
  const calendar = await (await get('/api/availability')).json();
  assert.deepEqual(Object.keys(calendar.settings).sort(), ['address', 'hours', 'phone']);
});

test('Две заявки за един час дават една резервация, едно известие и една разписка', async t => {
  const letters = [];
  const mailer = nodemailer.createTransport({ jsonTransport: true });
  const { get, post } = await setup(t, async message => {
    await new Promise(resolve => setTimeout(resolve, 50));
    const sent = await mailer.sendMail(message);
    letters.push(JSON.parse(sent.message));
  });
  const responses = await Promise.all([post(), post()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  assert.equal(letters.length, 2);
  assert.equal(letters[1].to[0].address, customer.email);
  assert.match(letters[1].html, /Промени часа/);
  assert.match(letters[1].text, /https:\/\/salon.example.org\/#change=[a-f0-9]{64}/);
  const [email] = letters;
  assert.equal(email.to[0].address, 'angel@example.org');
  assert.equal(email.replyTo[0].address, customer.email);
  for (const part of [customer.name, customer.phone, customer.message, customer.email,
      '4 януари 2027', '11:00 – 12:00', schedule.address, '60 минути', '10 €']) {
    assert.ok(email.text.includes(part), part);
  }
  const calendar = await (await get('/api/availability')).json();
  assert.equal(calendar.demo, false);
  assert.ok(!calendar.slots[customer.date].includes(customer.start));
  assert.ok(!JSON.stringify(calendar).includes(customer.name));
});

test('Личният линк премества само съответната резервация и не губи стария час при грешка', async t => {
  const letters = [];
  let reject = false;
  const { get, post } = await setup(t, msg => {
    if (reject) throw new Error('test');
    letters.push(msg);
  });
  assert.equal((await post()).status, 200);
  const token = letters[1].text.split('#change=')[1];
  const original = '2027-01-04 11:00';
  assert.equal((await post('inspect', { token: 'bad' })).status, 410);
  assert.deepEqual(await (await post('inspect', { token })).json(), { slot: original });
  const info = { token, slot: original, date: customer.date, start: '12:00' };
  assert.equal((await post('move', { ...info, slot: original.replace('11:00', '10:00') })).status, 410);
  assert.equal((await post('move', { ...info, start: '23:00' })).status, 409);
  reject = true;
  assert.equal((await post('move', info)).status, 502);
  assert.equal((await (await post('inspect', { token })).json()).slot, original);
  reject = false;
  assert.equal((await post('move', info)).status, 200);
  assert.match(letters.at(-2).text, /Предишен час/);
  assert.match(letters.at(-1).text, /12:00 – 13:00/);
  const cal = await (await get('/api/availability')).json();
  assert.ok(cal.slots[customer.date].includes('11:00'));
  assert.ok(!cal.slots[customer.date].includes('12:00'));
  assert.equal((await post('move', info)).status, 410);
});

test('Достъп с личен линк само за двамата администратори, промени в графика и изход', async t => {
  const letters = [];
  const { get, post } = await setup(t, msg => letters.push(msg), { test: 'owner@example.org' });
  assert.equal((await post('admin-list', {})).status, 401);
  await post('login', { email: 'unknown@example.org' });
  assert.equal(letters.length, 0);
  for (const email of ['angel@example.org', 'owner@example.org']) {
    await post('login', { account:email.split('@')[0] });
    const entry = letters.at(-1).text.split('#entry=')[1];
    assert.equal(letters.at(-1).to, email);
    assert.equal((await post('verify', { email, code: '00000000' })).status, 401);
    const login = await post('verify', { token:entry });
    assert.equal(login.status, 200);
    assert.equal((await post('verify', { token:entry })).status, 401);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await get('/api/availability',cookie)).json()).canManage,true);
    for (const path of ['/admin.html','/admin.js','/admin.css']) {
      assert.equal((await get(path)).status,404);
      const file = await get(path,cookie);
      assert.equal(file.status,200);
      assert.equal(file.headers.get('cache-control'),'no-store');
    }
    const list = await (await post('admin-list', {}, cookie)).json();
    assert.ok(Array.isArray(list.entries));
    const settings = { ...list.settings, special: { '2027-01-04': [12.5, 14.5], '2027-01-05': null } };
    assert.equal((await post('admin-settings', { settings }, cookie)).status, 200);
    assert.equal((await post('admin-settings', { settings: { ...settings, hours: [] } }, cookie)).status, 400);
    const cal = await (await get('/api/availability')).json();
    assert.deepEqual(cal.slots[customer.date], ['12:30', '13:30']);
    assert.equal(cal.slots['2027-01-05'], undefined);
    await post('logout', {}, cookie);
    assert.equal((await (await get('/api/availability',cookie)).json()).canManage,undefined);
    assert.equal((await get('/admin.html',cookie)).status,404);
    assert.equal((await post('admin-settings', { settings }, cookie)).status, 401);
  }
});

test('Запомнен браузър има достъп за 30 дни само след потвърждение', async t => {
  let time = now().getTime();
  const letters = [];
  const { get, post } = await setup(t, msg => letters.push(msg), {}, () => new Date(time));
  await post('login',{account:'owner'});
  await post('login',{account:'owner'});
  assert.equal(letters.length,1);
  const token = letters[0].text.split('#entry=')[1];
  const login = await post('verify',{token,remember:true});
  const header = login.headers.get('set-cookie');
  assert.match(header,/Max-Age=2592000/);
  const cookie = header.split(';')[0];
  time += 30 * 86400000 - 1;
  assert.equal((await get('/admin.html',cookie)).status,200);
  time++;
  assert.equal((await get('/admin.html',cookie)).status,404);
});

test('Личният линк изтича след 10 минути, а сесията след 8 часа', async t => {
  let time = now().getTime();
  const letters = [];
  const { get, post } = await setup(t, msg => letters.push(msg), {}, () => new Date(time));
  const request = async () => {
    await post('login', {email:'angel@example.org'});
    return letters.at(-1).text.split('#entry=')[1];
  };
  const token = await request();
  time += 600000;
  assert.equal((await post('verify',{token})).status,401);
  const login = await post('verify',{token:await request()});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/admin.html',cookie)).status,200);
  time += 8 * 3600000;
  assert.equal((await get('/admin.html',cookie)).status,404);
  assert.equal((await post('admin-list',{},cookie)).status,401);
});

test('Пробните писма отиват само до тестера, с изключение на линковете за вход', async t => {
  const letters = [];
  const { post } = await setup(t, msg => letters.push(msg), { test: 'owner@example.org' });
  await post();
  await post('contact', customer);
  assert.equal(letters.length, 3);
  assert.ok(letters.every(msg => msg.to === 'owner@example.org'));
  const token = letters[1].text.split('#change=')[1];
  const email = 'angel@example.org';
  await post('login', { email });
  const entry = letters.at(-1).text.split('#entry=')[1];
  const cookie = (await post('verify', { token:entry })).headers.get('set-cookie').split(';')[0];
  const slot = '2027-01-04 11:00';
  assert.equal((await post('admin-move', { slot, date: customer.date, start: '13:00' }, cookie)).status, 200);
  assert.equal((await post('inspect', { token })).status, 410);
  assert.equal((await post('admin-cancel', { slot: '2027-01-04 13:00' }, cookie)).status, 200);
  assert.equal((await (await post('admin-list', {}, cookie)).json()).entries.length, 0);
});

test('Подстригванията не се застъпват и при нов начален час на деня', () => {
  const settings = { ...schedule.defaults, special: { '2027-01-04': [10.5, 15.5] } };
  const cal = schedule.calendar(['2027-01-04 12:00'], false, now(), settings);
  assert.deepEqual(cal.slots[customer.date], ['13:30', '14:30']);
});

test('Блокиран час затваря само застъпващите се интервали за избрания ден', () => {
  const date = '2027-01-05';
  const settings = { ...schedule.defaults, special: { [date]: [10.5, 14.5] }, pauses: { [date]: ['12:00'] } };
  assert.equal(schedule.validateSettings(settings), '');
  const { slots } = schedule.calendar([], false, now(), settings);
  assert.deepEqual(slots[date], ['10:30', '13:30']);
  assert.ok(slots['2027-01-06'].includes('12:00'));
  assert.equal(schedule.fits(date + ' 11:30', settings), false);
  assert.equal(schedule.fits(date + ' 13:00', settings), true);
  assert.ok(schedule.validateSettings({ ...settings, pauses: { [date]: ['24:90'] } }));
  assert.ok(schedule.validateSettings({ ...settings, pauses: { '2027-02-29': ['11:00'] } }));
  assert.deepEqual(schedule.pausesFor(date, { ...settings, pauses: { [date]: [] } }, true), []);
});

test('Сървърът пази съществуващата резервация при почивен ден и отказва остаряла редакция', async t => {
  const letters = [];
  const { get, post } = await setup(t, message => letters.push(message));
  assert.equal((await post()).status, 200);
  const email = 'angel@example.org';
  await post('login', { email });
  const entry = letters.at(-1).text.split('#entry=')[1];
  const cookie = (await post('verify', { token:entry })).headers.get('set-cookie').split(';')[0];
  const initial = { ...schedule.defaults };
  const version = JSON.stringify(initial);
  const settings = { ...initial, special: { [customer.date]: null }, pauses: { '2027-01-05': ['10:00'] } };
  assert.equal((await post('admin-settings', { settings, version }, cookie)).status, 200);
  assert.equal((await post('admin-settings', { settings: initial, version }, cookie)).status, 409);
  const cal = await (await get('/api/availability')).json();
  assert.equal(cal.slots[customer.date], undefined);
  assert.equal(cal.slots['2027-01-05'][0], '11:00');
  assert.equal((await post('booking', { ...customer, date: '2027-01-05', start: '10:00' })).status, 409);
  assert.equal((await (await post('admin-list', {}, cookie)).json()).entries[0].slot, customer.date + ' ' + customer.start);
});

test('При грешка в пощата часът се връща в календара', async t => {
  let attempts = 0;
  const { post, get } = await setup(t, async () => {
    if (++attempts === 1) throw Object.assign(new Error(), {code: 'TEST'});
  });
  assert.equal((await post()).status, 502);
  assert.ok((await (await get('/api/availability')).json()).slots[customer.date].includes('11:00'));
  assert.equal((await post()).status, 200);
});

test('Минали часове, почивни дни и непълни данни се отхвърлят', async t => {
  const { post } = await setup(t, () => assert.fail('Не се очаква писмо.'));
  assert.equal((await post('booking', { ...customer, phone: '12' })).status, 400);
  assert.equal((await post('booking', { ...customer, start: '10:00' })).status, 409);
  assert.equal((await post('booking', { ...customer, date: '2027-01-10' })).status, 409);
  assert.equal((await post('booking', { ...customer, start: '11:30' })).status, 409);
  assert.equal((await post('contact', { ...customer, message: '   ' })).status, 400);
});

test('Писмото за контакт отива до Ангел с адрес за отговор', async t => {
  const messages = [];
  const { post } = await setup(t, message => messages.push(message));
  assert.equal((await post('contact')).status, 200);
  assert.equal(messages[0].to, 'angel@example.org');
  assert.equal(messages[0].replyTo.address, customer.email);
  assert.ok(messages[0].text.includes(customer.message));
});
