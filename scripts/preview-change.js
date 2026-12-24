import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { studioServer } from '../server.js';

const port = Number(process.env.PREVIEW_PORT || 3010);
const site = 'http://127.0.0.1:' + port;
const signingKey = randomBytes(32);
const email = 'demo@example.org';
let receipt, previewEntry;
const mail = { site, localhost:true, test:email, from:email, to:email, admins:[email,'owner@example.org'],
  transport:{ async sendMail(letter) {
    const token = letter.text?.match(/#entry=([a-f0-9]{64})$/)?.[1];
    if (token) previewEntry = token;
    if (letter.html?.includes('#change=cal-')) receipt = letter.html;
  } } };

// Both sides of the calendar use the same in-memory schedule.
const slots = [];
for (let day = 1; day <= 14; day++) {
  for (const hour of [8, 9, 11, 12, 14, 15]) {
    const start = new Date(Date.now() + day * 86400000);
    start.setUTCHours(hour, 0, 0, 0);
    slots.push({ start:start.toISOString(), end:new Date(+start + 45 * 60000).toISOString() });
  }
}
let booking = { ...slots[1], uid:'preview', eventTypeId:1, status:'accepted',
  attendees:[{name:'Демо клиент', email}] };
const free = () => ({ day:slots.filter(slot => booking.status === 'cancelled' || slot.start !== booking.start) });
const ok = data => Response.json({status:'success',data});
async function request(url, options) {
  const path = new URL(url).pathname;
  if (path === '/v2/slots') return ok(free());
  if (path === '/v2/bookings/' + booking.uid) return ok(booking);
  if (path === '/v2/bookings/' + booking.uid + '/cancel') {
    booking = { ...booking, status:'cancelled' };
    return ok(booking);
  }
  if (path === '/v2/bookings/' + booking.uid + '/reschedule') {
    const { start } = JSON.parse(options.body);
    const slot = free().day.find(item => item.start === start);
    if (!slot) return Response.json({}, {status:409});
    booking = { ...booking, ...slot, rescheduledFromUid:booking.uid, uid:randomBytes(12).toString('hex') };
    return ok(booking);
  }
  throw new Error('Unknown preview request');
}
function preview(path, req, res) {
  if (path === '/inbox' && req.method === 'GET') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(`<!doctype html><html lang="bg"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Пробна поща · Kortsalov Studio</title>
      <style>body{margin:12vh auto;padding:24px;max-width:30rem;color:#282420;background:#faf9f6;font:17px/1.6 system-ui}a{color:inherit}</style>
      <h1>Пробна поща</h1><p>Локална демонстрация с примерни данни.</p>
      ${previewEntry ? '<a href="/#entry=' + previewEntry + '">Отвори последния линк за вход</a>' :
      '<p>Натисни пет пъти логото в горната част на <a href="/">сайта</a>, избери получател и презареди тази страница.</p>'}</html>`);
    return true;
  }
  if (path === '/email' && req.method === 'GET') {
    if (booking.status === 'cancelled') {
      booking = { ...booking, uid:randomBytes(12).toString('hex'), status:'accepted', rescheduledFromUid:null };
      delivery = deliver();
    }
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    delivery.then(() => res.end(`<!doctype html><html lang="bg"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Пробен имейл · Kortsalov Studio</title>
      <p style="font:15px Arial;text-align:center;margin:32px auto">Пробен имейл · Всички часове са примерни</p>${receipt}</html>`))
      .catch(() => res.end('Грешка при зареждане на писмото.'));
  } else if (path === '/preview/slots') {
    res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({status:'success',data:free()}));
  } else return false;
  return true;
}
const server = studioServer({ mail, filename:':memory:', localPreview:true,
  calEvent:'https://cal.com/demo/preview', sync:{ eventId:1, signingKey, request, preview } });
server.listen(port,'127.0.0.1');
await once(server,'listening');
async function deliver() {
  const body = JSON.stringify({triggerEvent:'BOOKING_CREATED',payload:{uid:booking.uid,eventTypeId:1}});
  const response = await fetch(site+'/api/cal-webhook', { method:'POST', body,
    headers:{ 'x-cal-signature-256':createHmac('sha256',signingKey).update(body).digest('hex') } });
  if (!response.ok || !receipt) throw new Error('Неуспешна пробна резервация');
}
let delivery = deliver();
await delivery;
console.log(site + '/email');
