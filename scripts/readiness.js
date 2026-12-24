// Локална проверка на публичните полета. Не чете тайни, клиентски данни или поща.
import '../config.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const config = globalThis.STUDIO;
const provider = config.provider;
const checks = [
  [provider.name, 'Официално име на доставчика'],
  [provider.registeredAddress, 'Адрес на управление'],
  [/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(provider.email), 'Публичен имейл'],
  [config.address, 'Адрес на салона в началните настройки'],
  [config.phone, 'Телефон в началните настройки'],
  [provider.services, 'Доставчици на хостинг и поща'],
  [provider.transfers, 'Обработка извън ЕИП и приложими гаранции'],
  [provider.correspondence, 'Срокове за писма, логове и резервни копия']
];
let missing = 0;
for (const [value, label] of checks) {
  const ready = typeof value === 'string' ? Boolean(value.trim()) : value;
  console.log(ready ? '[попълнено]' : '[за преглед]', label);
  if (!ready) missing++;
}
for (const name of config.publishedPhotos) {
  if ((!config.photos.some(p => p.src === 'assets/photos/' + name) && !config.aboutPhotos.includes('assets/photos/' + name)) ||
      !existsSync(resolve(import.meta.dirname, '../assets/photos', name))) {
    console.log('[за преглед] Липсва снимка в галерията или на диска', name);
    missing++;
  }
}
console.log('Снимки в списъка за публикуване', config.publishedPhotos.length);
console.log('Провери ръчно регистрацията, ДДС, надзора, правата за снимките и контактите в управлението.');
console.log('Проверени са само полетата в config.js. Виж docs/before-launch.md.');
if (missing) process.exitCode = 1;
