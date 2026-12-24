// Събери публичните ресурси в един самостоятелен файл за показване на дизайна.
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import '../config.js';

const read = file => readFileSync(file, 'utf8');
const mime = {
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'
};
function inline(file) {
  const type = mime[extname(file).toLowerCase()];
  if (!file.startsWith('assets/') || file.includes('..') || !type) throw new Error('Провери файла ' + file);
  return 'data:' + type + ';base64,' + readFileSync(file).toString('base64');
}
const css = (read('style.css') + '\n' + read('admin.css')).replace(/url\((assets\/[^)]+)\)/g, (_, file) => 'url(' + inline(file) + ')');
const licenses = ['lora', 'onest'].map(font => read('assets/fonts/' + font + '-LICENSE.txt')).join('\n');
const config = globalThis.STUDIO;
// The standalone demo must never create a real appointment.
config.calEvent = '';
config.aboutPhotos = config.aboutPhotos.map(src => inline(src));
config.photos = config.photos.map(photo => ({ ...photo, src: inline(photo.src) }));
const admin = read('admin.html').split('<body>')[1].split('</body>')[0]
  .replaceAll('href="index.html"', 'href="?"')
  .replace(/(src|href)="(assets\/[^"]+)"/g, (_, attr, name) => attr + '="' + inline(name) + '"');
const gallery = read('gallery.html').split('<body>')[1].split('</body>')[0]
  .replaceAll('index.html#', '?#').replaceAll('gallery.html','?gallery')
  .replace(/src="(assets\/[^"]+)"/g, (_, file) => 'src="' + inline(file) + '"');
const js = [
  'globalThis.STUDIO = ' + JSON.stringify(config) + ';',
  read('schedule.js'), read('client.js'),
  'if (new URLSearchParams(location.search).has("admin")) {',
  'document.title = "Управление · Kortsalov Studio";',
  'document.body.innerHTML = ' + JSON.stringify(admin) + ';',
  read('admin.js'), '} else if (new URLSearchParams(location.search).has("gallery")) {',
  'document.title = "Прически · Kortsalov Studio";',
  'document.body.innerHTML = ' + JSON.stringify(gallery) + ';',
  read('gallery.js'), '} else {', read('app.js'), '}'
].join('\n');
const html = read('index.html')
  .replaceAll('href="gallery.html"', 'href="?gallery"')
  .replace('href="admin.html"', 'href="?admin"')
  .replace('<script src="theme.js"></script>', () => '<script>' + read('theme.js') + '</script>')
  .replace('<body>', '<body data-demo>')
  .replace(/<link rel="preload"[^>]+>/g, '')
  .replace(/<script defer src="[^"]+"><\/script>/g, '')
  .replace(/(src|href)="(assets\/[^"]+)"/g, (_, attr, name) => attr + '="' + inline(name) + '"')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>/*\n' + licenses + '\n*/\n' + css + '</style>')
  .replace('</body>', () => '<script>\n' + js.replace(/<\/script/gi, '<\\/script') + '\n</script></body>');
writeFileSync('Angel-demo.html', html);
