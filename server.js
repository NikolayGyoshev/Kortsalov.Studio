import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { smtpSettings } from './mail.js';
import { reservations } from './reservations.js';
import { calSettings } from './cal-sync.js';
import './config.js';
import './schedule.js';

const root = import.meta.dirname;
const schedule = globalThis.StudioSchedule;
const dbPath = resolve(root, 'data', 'calendar.sqlite');
const files = new Set(['index.html', 'gallery.html', 'gallery.js', 'admin.html', 'style.css', 'admin.css', 'config.js', 'schedule.js', 'cal.js', 'client.js', 'app.js', 'admin.js', 'theme.js']);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.avif': 'image/avif'
};

function openCalendar(filename) {
  if (filename !== ':memory:') mkdirSync(resolve(root, 'data'), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('CREATE TABLE IF NOT EXISTS bookings (slot TEXT PRIMARY KEY NOT NULL)');
  return db;
}

async function serveFile(req, res, pathname, catalog) {
  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  const path = resolve(root, name);
  const ext = extname(name).toLowerCase();
  const photo = catalog.photos.some(item => item.src === name) || catalog.aboutPhotos.includes(name);
  const asset = photo || name === 'assets/ak.svg' ||
    (path.startsWith(resolve(root, 'assets/fonts') + sep) && ext === '.woff2' && !name.includes(':'));
  if (types[ext] && (files.has(name) || asset)) {
    try {
      const body = name === 'config.js'
        ? Buffer.from('globalThis.STUDIO = ' + JSON.stringify(catalog) + ';')
        : await readFile(path);
      res.writeHead(200, {
        'Content-Type': types[ext],
        'Content-Length': body.length,
        'Cache-Control': photo || name.startsWith('admin.') ? 'no-store' : asset ? 'public, max-age=3600' : 'no-cache'
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (!['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  res.writeHead(404).end();
}

function json(res, code, payload) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function limitRequests() {
  const limits = new Map();
  return ip => {
    if (!limits.has(ip)) {
      limits.set(ip, { count: 0 });
      setTimeout(() => limits.delete(ip), 600000).unref();
    }
    return ++limits.get(ip).count > 10;
  };
}

function eventLink(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.origin !== 'https://cal.com' || url.username || url.password ||
      !/^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname)) {
    throw new Error('CAL_EVENT_URL трябва да е публична връзка https://cal.com/профил/услуга');
  }
  return url.origin + url.pathname;
}

export function studioServer({ mail = smtpSettings(process.env), filename = dbPath, now = () => new Date(), localPreview = false, calEvent = process.env.CAL_EVENT_URL, sync = calSettings(process.env) } = {}) {
  const config = globalThis.STUDIO;
  const approved = src => localPreview || config.publishedPhotos.some(name => src === 'assets/photos/' + name);
  const catalog = { ...config, calEvent: eventLink(calEvent ?? config.calEvent), photos: config.photos.filter(photo => approved(photo.src)),
    aboutPhotos: config.aboutPhotos.filter(approved) };
  if (sync && (!mail || !catalog.calEvent)) throw new Error('CAL_SYNC изисква STUDIO_LIVE, поща и CAL_EVENT_URL.');
  catalog.calSync = !!sync;
  if (localPreview && sync?.preview) catalog.calPreview = true;
  const db = mail ? openCalendar(filename) : null;
  const api = db && reservations(db, mail, now, catalog.calEvent, sync);
  api?.purge();
  const cleanup = api && setInterval(() => {
    try { api.purge(); } catch { console.error('Грешка при изчистване на минали резервации.'); }
  }, 3600000).unref();
  const routes = new Set(['booking', 'contact', 'inspect', 'move', 'cancel', 'login', 'verify', 'logout', 'session',
    'review', 'admin-review', 'admin-list', 'admin-settings', 'admin-move', 'admin-cancel', 'admin-receipt']);
  const limited = limitRequests();
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://api.cal.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      } catch {
        return res.writeHead(400).end();
      }
      if (catalog.calPreview && sync.preview(pathname, req, res)) return;
      if (req.method === 'GET' && pathname === '/api/availability') {
        const calendar = api ? api.availability() : schedule.calendar([], true, now());
        const session = api && req.headers.cookie?.includes('ak_admin=') &&
          await api.handle('session', {}, req, res);
        const { hours, address, phone } = calendar.settings;
        return json(res, 200, { ...calendar, ...(session?.active && {canManage:true}), settings: { hours, address, phone } });
      }
      if (['GET', 'HEAD'].includes(req.method)) {
        if (pathname.startsWith('/admin.')) {
          const session = await api?.handle('session', {}, req, res);
          if (!session?.active) return res.writeHead(404, {'Cache-Control':'no-store'}).end();
        }
        return await serveFile(req, res, pathname, catalog);
      }
      if (req.method === 'POST' && pathname === '/api/cal-webhook' && api?.cal) {
        const parts = [];
        let total = 0;
        for await (const part of req) {
          total += part.length;
          if (total > 524288) return json(res,413,{});
          parts.push(part);
        }
        const {status=200,...body} = await api.cal.webhook(Buffer.concat(parts),req.headers['x-cal-signature-256']);
        return json(res,status,body);
      }
      const kind = pathname.slice(5);
      if (req.method !== 'POST' || !pathname.startsWith('/api/') || !routes.has(kind)) {
        return json(res, 404, { error: 'Невалидна заявка.' });
      }
      if (!mail) return json(res, 503, { error: 'Демо режим. Изпращането е изключено.' });
      if (req.headers['sec-fetch-site'] === 'cross-site' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
        return json(res, 415, { error: 'Невалиден формат.' });
      }
      if (mail.site && req.headers.origin && req.headers.origin !== mail.site) {
        return json(res, 403, { error: 'Грешен адрес на сайта.' });
      }
      if (!kind.startsWith('admin-') && !['logout', 'session'].includes(kind) && limited(req.socket.remoteAddress + ':' + kind)) {
        return json(res, 429, { error: 'Много опити за кратко време. Опитай пак след 10 минути.' });
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (kind === 'admin-settings' ? 131072 : 16384)) return json(res, 413, { error: 'Съобщението е твърде дълго.' });
        chunks.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString()); }
      catch { return json(res, 400, { error: 'Невалидна заявка.' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error: 'Невалидна заявка.' });
      const { status = 200, ...payload } = await api.handle(kind, body, req, res);
      return json(res, status, payload);
    } catch (error) {
      console.error('Грешка на сървъра', error.code ?? 'HTTP');
      if (!res.headersSent) json(res, 500, { error: 'Временна грешка. Опитай отново.' });
      else res.end();
    }
  });
  server.once('close', () => { clearInterval(cleanup); db?.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'release') {
    const slot = process.argv.slice(3).join(' ');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(slot)) throw new Error('Очакван формат YYYY-MM-DD HH:MM');
    const db = openCalendar(dbPath);
    const result = db.prepare('DELETE FROM bookings WHERE slot = ?').run(slot);
    db.close();
    console.log(result.changes ? 'Освободен час — ' + slot : 'Няма такава резервация.');
  } else {
    const host = process.env.HOST || '127.0.0.1';
    const port = Number(process.env.PORT || 3000);
    const mail = smtpSettings(process.env);
    if (mail?.localhost && !['127.0.0.1', 'localhost'].includes(host)) throw new Error('Пробният сървър е само за този компютър.');
    const localPreview = ['127.0.0.1', 'localhost'].includes(host) && (!mail || mail.localhost);
    studioServer({ mail, localPreview, filename: mail?.test ? resolve(root, 'data', 'test.sqlite') : dbPath }).listen(port, host, () => {
      console.log('http://' + host + ':' + port + (mail?.test ? ' · Пробна поща' : mail ? ' · Изпращането е включено' : ' · Демо режим'));
    });
  }
}
