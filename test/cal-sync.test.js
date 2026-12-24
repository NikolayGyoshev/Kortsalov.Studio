import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { studioServer } from '../server.js';
import { calSettings } from '../cal-sync.js';

test('Cal.com sync requires server credentials', () => {
  assert.equal(calSettings({}),null);
  assert.throws(() => calSettings({CAL_SYNC:'true'}));
});

test('Cal.com signed delivery, booking changes, cancellation and schedule edits',async t => {
  const inbox = [], updates = [];
  const email = 'test@example.org';
  const mail = { transport:{sendMail:async letter=>inbox.push(letter)},site:'https://test.invalid',
    test:email,from:email,to:email,admins:[email],localhost:true };
  const original = { uid:'old',eventTypeId:12,status:'accepted',start:'2030-07-01T10:00:00Z',
    end:'2030-07-01T10:45:00Z',attendees:[{name:'Guest',email:'guest@example.org'}]};
  const next = {...original,uid:'next',rescheduledFromUid:'old',start:'2030-07-02T11:00:00Z',end:'2030-07-02T11:45:00Z'};
  const signingKey = 'test-signing-key-not-for-production';
  const ok = data => Response.json({status:'success',data});
  let moves=0, cancels=0, fail=false;
  const request = async (url,options) => {
    const path = new URL(url).pathname;
    if (path === '/v2/slots') return ok({day:[{start:next.start,end:next.end}]});
    if (path === '/v2/bookings/next/cancel') {
      assert.equal(options.headers.Authorization,undefined);
      assert.equal(JSON.parse(options.body).cancelSubsequentBookings,undefined);
      cancels++;
      return fail ? Response.json({}, {status:503}) : ok({...next,status:'cancelled'});
    }
    if (path === '/v2/bookings/old/reschedule') {
      assert.equal(options.headers.Authorization,undefined);
      assert.deepEqual(JSON.parse(options.body),{start:'2030-07-02T11:00:00.000Z'});
      moves++;
      return ok(next);
    }
    assert.equal(options.headers.Authorization,'Bearer test-key');
    if (path === '/v2/bookings/old') return ok(original);
    if (path === '/v2/bookings/next') return ok(next);
    if (path === '/v2/event-types/12') return ok({id:12,slug:'45min',scheduleId:34});
    if (path === '/v2/schedules/34') {
      if (options.method === 'PATCH') {
        if (fail) return Response.json({status:'error'},{status:403});
        updates.push(JSON.parse(options.body));
      }
      return ok({id:34,timeZone:'Europe/Sofia',overrides:[{date:'2030-08-01',startTime:'10:00',endTime:'12:00'}]});
    }
    throw new Error(path);
  };
  const server = studioServer({mail,filename:':memory:',now:()=>new Date('2030-06-25T10:00:00Z'),
    calEvent:'https://cal.com/akortsalov/45min',sync:{key:'test-key',signingKey,eventId:12,scheduleId:34,request}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const site = 'http://127.0.0.1:'+server.address().port;
  const post = (kind,body,headers={})=>fetch(site+'/api/'+kind,{method:'POST',
    headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  function hook(triggerEvent,uid) {
    const body = {triggerEvent,payload:{uid,eventTypeId:12}};
    return post('cal-webhook',body,{'x-cal-signature-256':createHmac('sha256',signingKey).update(JSON.stringify(body)).digest('hex')});
  }
  assert.doesNotMatch(await (await fetch(site+'/config.js')).text(),/test-key|test-signing-key/);
  assert.equal((await post('cal-webhook',{})).status,401);
  await Promise.all([hook('BOOKING_CREATED','old'),hook('BOOKING_CREATED','old')]);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].to,email);
  assert.match(inbox[0].text,/13:00 – 13:45/);
  assert.match(inbox[0].text,/45 минути · 10 €\n/);
  const token = inbox[0].text.split('#change=')[1];
  const info = await (await post('inspect',{token})).json();
  assert.deepEqual(info,{slot:'2030-07-01 13:00',end:'13:45',cal:true});
  const body = {slot:info.slot,token,date:'2030-07-02',start:'14:00',end:'14:45'};
  assert.equal((await post('move',{...body,start:'15:00'})).status,409);
  assert.equal((await post('move',body)).status,200);
  assert.equal((await post('move',body)).status,410);
  assert.equal(moves,1);
  await hook('BOOKING_RESCHEDULED','next');
  assert.equal(inbox.length,2);
  const newToken = inbox[1].text.split('#change=')[1];
  assert.notEqual(newToken,token);
  await post('login',{email});
  const login = await post('verify',{token:inbox.at(-1).text.split('#entry=')[1]});
  const auth = {cookie:login.headers.get('set-cookie').split(';')[0]};
  const admin = async()=> (await post('admin-list',{},auth)).json();
  const {entries,settings} = await admin();
  assert.equal(entries.length,1);
  assert.equal(entries[0].slot,'2030-07-02 14:00');
  assert.ok(inbox[1].html.includes('https://test.invalid/#cancel='+newToken));
  const cancel = {token:newToken,slot:entries[0].slot};
  assert.equal((await post('cancel',{...cancel,token})).status,410);
  assert.equal((await post('cancel',{...cancel,slot:info.slot})).status,410);
  assert.equal(cancels,0);
  fail=true;
  assert.equal((await post('cancel',cancel)).status,502);
  assert.equal((await post('inspect',cancel)).status,200);
  fail=false;
  assert.deepEqual(await (await post('cancel',cancel)).json(),{cancelled:true});
  assert.equal((await post('cancel',cancel)).status,410);
  assert.equal(cancels,2);
  assert.equal((await admin()).entries.length,0);
  await hook('BOOKING_CANCELLED','next');
  assert.equal((await post('inspect',{token:newToken})).status,410);
  assert.equal((await admin()).entries.length,0);
  settings.hours[0]=[9.25,18];
  settings.special['2030-07-03']=[10,16];
  settings.pauses['2030-07-03']=['12:00'];
  assert.equal((await post('admin-settings',{settings})).status,401);
  assert.equal((await post('admin-settings',{settings},auth)).status,200);
  assert.deepEqual(updates[0].availability[0],{days:['Monday'],startTime:'09:15',endTime:'18:00'});
  assert.deepEqual(updates[0].overrides.map(o=>o.startTime),['10:00','10:00','13:00']);
  fail=true;
  settings.hours[0]=null;
  assert.equal((await post('admin-settings',{settings},auth)).status,502);
  assert.deepEqual((await admin()).settings.hours[0],[9.25,18]);
});
