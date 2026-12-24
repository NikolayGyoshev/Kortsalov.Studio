import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { studioServer } from '../server.js';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const outbox = [];
const server = studioServer({
  calEvent: '',
  localPreview: true,
  filename: ':memory:',
  mail: {
    transport: { sendMail: async message => outbox.push(message) },
    from: 'studio@example.org', to: 'angel@example.org', admins: ['angel@example.org'], localhost: true
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  for (const demo of [true, false]) {
    const url = demo ? pathToFileURL('Angel-demo.html').href : 'http://127.0.0.1:' + server.address().port;
    const page = await browser.newPage({ viewport: { width: 1280, height: 768 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) {
        errors.push('Външна заявка при зареждане на сайта');
      }
    });
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('dialog', async d => { errors.push(d.message()); await d.dismiss(); });
    await page.goto(url);
    assert.match(await page.title(), /^Kortsalov Studio/);
    assert.equal(await page.textContent('#name'), 'Kortsalov Studio');
    assert.equal(await page.getAttribute('.brand img','alt'), 'АК');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForSelector('.times button', {state:'attached'});
    assert.ok(!await page.isVisible('#booking'));
    for (const area of ['#gallery', '#contact']) {
      const links = await page.locator(area + ' .socials a').evaluateAll(elements =>
        elements.map(a => [a.href, a.target, a.rel]));
      assert.deepEqual(links, [
        ['https://www.instagram.com/a_korcalov/', '_blank', 'noopener noreferrer'],
        ['https://www.tiktok.com/@a.korcalov', '_blank', 'noopener noreferrer']
      ]);
    }
    await page.click('footer [data-info="storage"]');
    await page.click('#forget-theme');
    assert.equal(await page.evaluate(() => localStorage.getItem('ak-theme')), null);
    await page.click('#information .close');
    await page.click('#contact-form [data-info="privacy"]');
    assert.ok(await page.isVisible('#privacy'));
    await page.keyboard.press('Escape');
    await page.locator('#portrait img.active').evaluate(img => img.decode());
    await page.click('#slide-next');
    assert.equal(await page.textContent('#slide-index'), '02');
    await page.click('#slide-prev');
    assert.equal(await page.textContent('#slide-index'), '01');
    const photos = page.locator('.photos button');
    const count = await photos.count();
    if (count) {
      await page.click('nav a[href="#gallery"]');
      await photos.first().click();
      await page.click('#photo-prev');
      assert.equal(await page.textContent('#photo-count'), count + ' / ' + count);
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < count; i++) {
        await page.locator('#lightbox img').evaluate(img => img.decode());
        assert.equal(await page.textContent('#photo-caption'), await photos.nth(i).locator('img').getAttribute('alt'));
        await page.click('#photo-next');
      }
      await page.click('#lightbox .close');
      assert.ok(!await page.isVisible('#lightbox'));
      await page.click('.gallery-head a');
    }
    await page.waitForSelector('#request[open]');
    assert.ok(await page.locator('#request').evaluate(el => el.scrollHeight <= el.clientHeight));
    await page.fill('#booking-form [name=name]', 'Тест Клиент');
    const selection = await page.textContent('#summary-time');
    for (const pane of ['terms', 'privacy']) {
      await page.click('#booking-form [data-info="' + pane + '"]');
      assert.ok(await page.isVisible('#information #' + pane));
      await page.keyboard.press('Escape');
      assert.ok(await page.isVisible('#request'));
      assert.equal(await page.inputValue('#booking-form [name=name]'), 'Тест Клиент');
      assert.equal(await page.textContent('#summary-time'), selection);
    }
    await page.fill('#booking-form [name=phone]', '0000000000');
    await page.fill('#booking-form [name=email]', 'test@example.org');
    await page.click('#booking-form [type=submit]');
    assert.equal(await page.isVisible('#demo-schedule'), demo);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ak-booking-contact')), null);
    await page.locator('.times button').first().click();
    await page.click('#back-details');
    assert.equal(await page.inputValue('#booking-form [name=name]'), 'Тест Клиент');
    await page.click('#booking-form [type=submit]');
    await page.click('#proceed');
    await page.waitForSelector('#result[open]');
    assert.equal(outbox.length, demo ? 0 : 2);
    assert.equal((await page.textContent('#preview')).includes('Тест Клиент'), demo);
    if (demo) {
      await page.click('#demo-move');
    } else {
      const link = outbox[1].text.split('#change=')[1];
      assert.ok(link);
      const emailPage = await browser.newPage({ viewport: { width: 580, height: 800 } });
      await emailPage.setContent('<meta charset="UTF-8">' + outbox[1].html);
      await emailPage.locator('body > div').screenshot({ path: 'docs/receipt.png' });
      await emailPage.close();
      await page.goto('about:blank');
      await page.goto(url + '/#change=' + link);
    }
    await page.waitForSelector('#change-info');
    await page.locator('.times button').first().click();
    await page.click('#proceed');
    await page.click('#confirm-move');
    await page.waitForSelector('#result[open]');
    assert.match(await page.textContent('#result-title'), /променен/);
    await page.click('#result .btn.close');
    assert.equal(outbox.length, demo ? 0 : 4);
    await page.click('#manage');
    if (!demo) {
      await page.fill('#login [name=email]', 'angel@example.org');
      await page.click('#login [type=submit]');
      await page.waitForSelector('#code-label');
      await page.fill('#login [name=code]', outbox.at(-1).text.match(/\d{8}/)[0]);
      await page.click('#login [type=submit]');
    }
    await page.waitForSelector('#planner');
    assert.match(await page.title(), /Kortsalov Studio/);
    assert.ok(page.url().endsWith(demo ? '?admin' : '/admin.html'));
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.click('#show-bookings');
    await page.locator('#appointments .entry-actions button').first().click();
    await page.waitForSelector('#moving');
    await page.click('#planner-next');
    await page.locator('.date-cell:enabled:not(.outside,.off)').nth(6).click();
    await page.locator('.slot.free').first().click();
    await page.click('#accept');
    await page.waitForSelector('#moving', {state:'hidden'});
    assert.match(await page.textContent('#day-entries'), /Тест Клиент/);
    assert.ok(await page.locator('.slot.booked').first().isDisabled());
    await page.click('#today');
    await page.click('#planner-next');
    await page.locator('.date-cell:enabled:not(.outside,.off)').nth(9).click();
    const day = await page.getAttribute('.date-cell[aria-pressed=true]', 'data-date');
    const chosen = await page.locator('.slot.free b').first().textContent();
    if (demo) {
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:'docs/admin.png',fullPage:true});
      await page.click('#theme');
      await page.screenshot({path:'docs/admin-dark.png',fullPage:true});
      await page.click('#theme');
      for (const width of [390, 320, 365, 600, 850, 851, 980, 1024, 1280]) {
        await page.setViewportSize({width, height: 768});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        if (width === 390) await page.screenshot({path:'docs/admin-mobile.png',fullPage:true});
      }
    }
    const selectedSlot = page.locator('.slot').filter({ hasText: chosen });
    await selectedSlot.click();
    assert.match(await selectedSlot.textContent(), /Блокиран/);
    await page.click('#day-save');
    await page.click('#accept');
    await page.waitForSelector('#admin-status:not(:empty)');
    assert.match(await page.textContent('#admin-status'), /запазени/);
    assert.ok(!(await page.evaluate(async date => (await studioClient.getAvailability()).slots[date], day)).includes(chosen));
    await page.click('#day-reset');
    await page.click('#accept');
    await page.waitForSelector('#day-reset', {state:'hidden'});
    assert.match(await selectedSlot.textContent(), /Свободен/);
    await page.uncheck('#single-hours input');
    await page.click('#day-save');
    await page.click('#accept');
    await page.waitForSelector('#day-reset');
    assert.equal(await page.evaluate(async date => (await studioClient.getAvailability()).slots[date], day), undefined);
    await page.click('#day-reset');
    await page.click('#accept');
    await page.waitForSelector('#day-reset', {state:'hidden'});
    await page.click('#today');
    await page.click('#show-bookings');
    await page.waitForSelector('#appointments .entry');
    assert.match(await page.textContent('#appointments'), /Тест Клиент/);
    await page.fill('#find-client', 'непознато име');
    assert.equal(await page.locator('#all-entries .entry').count(), 0);
    await page.fill('#find-client', 'тест клиент');
    assert.match(await page.textContent('#all-entries'), /Тест Клиент/);
    await page.fill('#find-client', '');
    if (demo) await page.screenshot({path:'docs/appointments.png',fullPage:true});
    await page.click('#show-hours');
    await page.locator('#week-hours select').first().selectOption('9.5');
    await page.fill('#work-form [name=address]', 'Примерен адрес');

    await page.uncheck('#week-hours .period-row:nth-child(6) input');
    await page.click('#back-home');
    await page.waitForSelector('#decision[open]');
    assert.match(await page.textContent('#review'), /Събота/);
    if (demo) {
      await page.mouse.move(0,0);
      await page.screenshot({path:'docs/confirm.png'});
      await page.setViewportSize({width:360,height:780});
      await page.screenshot({path:'docs/confirm-mobile.png'});
      await page.click('#stay');
      await page.screenshot({path:'docs/work-mobile.png',fullPage:true});
      await page.click('#back-home');
      await page.waitForSelector('#decision[open]');
      await page.setViewportSize({width:1280,height:840});
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#decision', {state:'hidden'});
    await page.click('#show-calendar');
    await page.click('#stay');
    assert.ok(await page.isVisible('#work-form'));
    await page.goBack();
    await page.click('#stay');
    assert.equal(await page.inputValue('#work-form [name=address]'), 'Примерен адрес');
    if (demo) {
      await page.screenshot({path:'docs/work.png',fullPage:true});
      await page.reload();
      await page.waitForSelector('#work-form');
      assert.equal(await page.inputValue('#work-form [name=address]'), 'Примерен адрес');
    }
    await page.click('#work-form [type=submit]');
    await page.click('#accept');
    await page.waitForSelector('#admin-status:not(:empty)');
    assert.match(await page.textContent('#admin-status'), /запазени/);
    await page.fill('#work-form [name=phone]', '0000000000');
    await page.click('#show-bookings');
    await page.click('#accept');
    await page.waitForSelector('#appointments');
    await page.click('#show-hours');
    await page.waitForSelector('#work-form');
    assert.equal(await page.inputValue('#work-form [name=phone]'), '0000000000');
    await page.fill('#work-form [name=address]', 'Друго място');
    await page.click('#back-home');
    await page.click('#discard');
    await page.waitForSelector('#manage');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#theme');
    await page.reload();
    await page.waitForSelector('.times button', {state:'attached'});
    assert.equal(await page.getAttribute('html','data-theme'), 'dark');
    assert.match(await page.textContent('#hours'), /09:30/);
    assert.equal(await page.locator('[data-address]').first().textContent(), 'Примерен адрес');
    assert.deepEqual(errors, []);
    console.log(demo ? 'Самостоятелен файл — OK' : 'Заявка през локалния сървър с тестова поща — OK');
    await page.close();
  }
  // Провери публичния режим без изпращане на заявки към социалните мрежи.
  const publicServer = studioServer({ mail: null });
  publicServer.listen(0, '127.0.0.1');
  await once(publicServer, 'listening');
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 835 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const external = [];
    page.context().on('request', request => {
      if (!request.url().startsWith('http://127.0.0.1:')) external.push(request.url());
    });
    await page.goto('http://127.0.0.1:' + publicServer.address().port);
    await page.waitForSelector('.times button', {state:'attached'});
    assert.equal(await page.locator('.portrait img:not([alt="АК"])').count(), globalThis.STUDIO.publishedPhotos.length);
    await page.click('#theme');
    const calLinks = await page.locator('a[href="https://cal.com/akortsalov/45min"]').count();
    assert.equal(calLinks, 6);
    assert.equal(await page.locator('a[href="#booking"]').count(), 0);
    await page.click('footer [data-info=privacy]');
    await page.click('#privacy [data-info=storage]');
    assert.ok(await page.isVisible('#storage'));
    await page.click('#information .close');
    assert.ok(!await page.isVisible('#request'));
    assert.equal(external.length, 0);
    const profiles = ['https://www.instagram.com/a_korcalov/', 'https://www.tiktok.com/@a.korcalov'];
    const contacts = page.locator('#contact .socials a');
    assert.deepEqual(await contacts.evaluateAll(links => links.map(a => a.href)), profiles);
    for (const link of await contacts.all()) {
      // След проверка на истинския адрес симулирай външна страница на друг локален порт.
      const expected = 'http://127.0.0.1:' + server.address().port + '/assets/ak.svg';
      await link.evaluate((a, url) => { a.href = url; }, expected);
      const popup = page.waitForEvent('popup');
      await link.click();
      const tab = await popup;
      await tab.waitForURL(expected, { timeout: 5000 });
      assert.equal(await tab.evaluate(() => window.opener), null);
      assert.equal(await tab.evaluate(() => document.referrer), '');
      await tab.close();
    }
    assert.deepEqual(external, []);
    console.log('Публична галерия, мобилен изглед, поверителност и социални линкове — OK');
  } finally { publicServer.close(); }
} finally {
  await browser.close();
  server.close();
}
