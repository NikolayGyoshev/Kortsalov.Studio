import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

await mkdir('docs', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1440, 390, 1280, 1024, 800, 751, 600, 360, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width < 750 ? 850 : 960 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL('Angel-demo.html').href);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width === 1440 || width === 390) {
      await page.locator('.photos img').evaluateAll(imgs => Promise.all(imgs.map(img => {
        img.loading = 'eager';
        return img.decode();
      })));
      await page.screenshot({path: 'docs/' + (width === 1440 ? 'desktop' : 'mobile') + '.png', fullPage: true});
      await page.screenshot({path: width === 1440 ? 'docs/home.png' : 'docs/home-mobile.png'});
      await page.click('#theme');
      await page.mouse.move(0, 0);
      await page.screenshot({path: width === 1440 ? 'docs/dark.png' : 'docs/dark-mobile.png'});
      await page.click('#theme');
      await page.locator('#contact').screenshot({path: 'docs/social' + (width === 390 ? '-mobile' : '') + '.png'});
      await page.click('footer [data-info="privacy"]');
      await page.locator('#information').screenshot({path: 'docs/privacy' + (width === 390 ? '-mobile' : '') + '.png'});
      await page.click('#information .close');
      await page.evaluate(() => window.scrollTo(0,0));
      if (width === 390) await page.click('.menu');
      await page.click('nav a[href*="gallery"]');
      await page.waitForSelector('.photos button');
      await page.evaluate(() => Promise.all(Array.from(document.querySelectorAll('img[src]'), img => { img.loading = 'eager'; return img.decode(); })));
      {
        const bounds = await page.locator('#gallery').boundingBox();
        await page.screenshot({
          path: 'docs/' + (width === 1440 ? 'gallery' : 'gallery-mobile') + '.png', fullPage: true,
          clip: { x: 0, y: Math.ceil(bounds.y), width, height: Math.floor(bounds.height) - 1 }
        });
      }
    }
    console.log(width, await page.locator('main').boundingBox());
    if (width === 390 || width === 1440) {
      await page.click('.top-tools a');
      assert.ok(await page.isVisible('#request'));
      assert.ok(!await page.isVisible('#booking'));
      const suffix = width === 390 ? '-mobile' : '';
      await page.locator('#request').screenshot({path:'docs/details'+suffix+'.png'});
      await page.check('#remember');
      await page.fill('#booking-form [name=name]', 'Иван Петров');
      await page.fill('#booking-form [name=email]', 'ivan@example.com');
      await page.fill('#booking-form [name=phone]', '123');
      await page.click('#booking-form [type=submit]');
      assert.match(await page.textContent('#booking-form .error'), /телефон/);
      await page.fill('#booking-form [name=phone]', '+359 00 000 0000');
      await page.fill('#booking-form [name=message]', 'Желая късо подстригване.');
      await page.click('#booking-form [type=submit]');

      const month = await page.textContent('#month-label');
      await page.click('#next-month');
      assert.notEqual(await page.textContent('#month-label'), month);
      await page.click('#prev-month');
      await page.locator('.days button:enabled').last().click();
      const time = page.locator('.times button').first();
      const date = await page.locator('.days [aria-pressed=true]').getAttribute('data-date');
      const value = await time.textContent();
      await time.click();
      await page.locator('#booking').screenshot({path:'docs/booking'+suffix+'.png'});
      await page.click('#proceed');
      assert.ok(await page.isVisible('#result'));
      assert.match(await page.textContent('#preview'), /Иван Петров/);
      assert.ok((await page.textContent('#preview')).includes(value));
      if (width === 1440) await page.locator('#result').screenshot({path: 'docs/email.png'});
      await page.click('#result .btn.close');
      await page.reload();
      await page.click('.hero a[href="#booking"]');
      assert.equal(await page.inputValue('#booking-form [name=name]'), 'Иван Петров');
      assert.equal(await page.inputValue('#booking-form [name=message]'), '');
      await page.uncheck('#remember');
      assert.equal(await page.evaluate(()=>localStorage.getItem('ak-booking-contact')), null);
      await page.click('#booking-form [type=submit]');
      await page.waitForSelector('#reset-demo');
      await page.click('[data-date="' + date + '"]');
      assert.ok(!(await page.locator('.times button').allTextContents()).includes(value));
      await page.click('#reset-demo');
      await page.click('[data-date="' + date + '"]');
      assert.ok((await page.locator('.times button').allTextContents()).includes(value));
      await page.click('#booking .close');
      await page.fill('#contact-form [name=name]', 'Иван Петров');
      await page.fill('#contact-form [name=email]', 'ivan@example.com');
      await page.fill('#contact-form textarea', 'Може ли да променим часа?');
      await page.click('#contact-form [type=submit]');
      assert.match(await page.textContent('#preview'), /Може ли/);
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
