// Споделена логика за страницата, локалния преглед и Node сървъра.
globalThis.StudioSchedule = (() => {
  const config = globalThis.STUDIO;
  const { minutes, price, hours, daysAhead, closedDates, blockedSlots } = config;
  if (!Number.isInteger(minutes) || minutes < 1 || hours.length !== 7 || !Number.isInteger(daysAhead) || daysAhead < 1) {
    throw new Error('Провери minutes, hours и daysAhead в config.js.');
  }
  const defaults = { hours, special: {}, pauses: {}, address: config.address.trim(), phone: config.phone.trim() };
  const addressOf = settings => settings.address || 'Адресът се уточнява с Ангел.';
  const address = addressOf(defaults);
  const localClock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const dayNames = ['Понеделник', 'Вторник', 'Сряда', 'Четвъртък', 'Петък', 'Събота', 'Неделя'];
  const pad = n => String(n).padStart(2, '0');
  const time = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
  const weekday = date => (new Date(date).getUTCDay() + 6) % 7;
  const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  const displayDate = (date, year = true) => new Intl.DateTimeFormat('bg-BG', {
    timeZone: 'UTC', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {})
  }).format(new Date(date));
  const dayLabel = (date, year) => dayNames[weekday(date)] + ', ' + displayDate(date, year);
  const range = start => start + ' – ' + time(+start.slice(0, 2) * 60 + +start.slice(3) + minutes);
  const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
  function hoursLabel({ hours } = defaults) {
    const groups = [];
    for (let i = 0; i < 7; i++) {
      if (!hours[i]) continue;
      const start = i;
      const [from, to] = hours[i];
      while (i < 6 && String(hours[i]) === String(hours[i + 1])) i++;
      const period = days[start] + (i > start ? ' – ' + days[i] : '');
      groups.push(period + '  ' + time(from * 60) + ' – ' + time(to * 60));
    }
    return groups.join('\n') || 'Само с предварителна уговорка';
  }
  const isDate = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && shift(date, 0) === date;
  const isPeriod = p => p === null || (Array.isArray(p) && p.length === 2 &&
    p.every(h => typeof h === 'number' && Number.isInteger(h * 4) && h >= 0 && h <= 24) &&
    (p[1] - p[0]) * 60 >= minutes);
  function validateSettings(s) {
    if (!Array.isArray(s?.hours) || s.hours.length !== 7 || !s.hours.every(isPeriod))
      return 'Въведи началото и края на всеки работен ден. Остави време за поне едно подстригване.';
    if (!s.special || typeof s.special !== 'object' || Array.isArray(s.special) ||
        !Object.entries(s.special).every(([date, period]) => isDate(date) && isPeriod(period)))
      return 'Провери датите и часовете за изключенията.';
    if (s.pauses !== undefined && (!s.pauses || typeof s.pauses !== 'object' || Array.isArray(s.pauses) ||
        !Object.entries(s.pauses).every(([date, times]) => isDate(date) && Array.isArray(times) &&
          times.every(t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)))))
      return 'Провери блокираните часове.';
    if (typeof s.address !== 'string' || s.address.length > 200 ||
        typeof s.phone !== 'string' || !/^[+\d ().-]{0,30}$/.test(s.phone)) return 'Провери адреса и телефона.';
    return '';
  }
  const localNow = now => localClock.format(now).replace(', ', ' ');
  const atMinute = start => +start.slice(0, 2) * 60 + +start.slice(3);
  const overlaps = (a, b) => Math.abs(atMinute(a) - atMinute(b)) < minutes;
  const periodFor = (date, settings) => Object.hasOwn(settings.special, date) ? settings.special[date] :
    closedDates.includes(date) ? null : settings.hours[weekday(date)];
  function timesFor(period) {
    const result = [];
    if (period) {
      for (let i = period[0] * 60; i + minutes <= period[1] * 60; i += minutes) result.push(time(i));
    }
    return result;
  }
  function pausesFor(date, settings, demo) {
    if (settings.pauses?.[date]) return settings.pauses[date];
    if (!demo) return [];
    return timesFor(periodFor(date, settings)).filter(start => (Number(date.slice(-2)) + Number(start.slice(0, 2))) % 4 === 1);
  }
  function fits(slot, settings) {
    const [date, start] = slot.split(' ');
    const period = periodFor(date, settings);
    return period && period[0] * 60 <= atMinute(start) && atMinute(start) + minutes <= period[1] * 60 &&
      !pausesFor(date, settings, false).some(t => overlaps(t, start));
  }
  function calendar(occupied = [], demo = false, now = new Date(), settings = defaults) {
    const [today, currentTime] = localNow(now).split(' ');
    const until = shift(today, daysAhead - 1);
    const busy = new Map();
    for (const slot of [...blockedSlots, ...occupied]) {
      const [date, start] = slot.split(' ');
      if (!busy.has(date)) busy.set(date, []);
      busy.get(date).push(start);
    }
    const slots = {};
    for (let date = today; date <= until; date = shift(date, 1)) {
      const taken = [...(busy.get(date) || []), ...pausesFor(date, settings, demo)];
      const available = timesFor(periodFor(date, settings)).filter(start =>
        (date !== today || start > currentTime) && !taken.some(t => overlaps(t, start)));
      if (available.length) slots[date] = available;
    }
    return { today, until, slots, demo, settings };
  }
  function validateDetails(kind, input) {
    const data = {};
    for (const key of ['name', 'email', 'phone', 'message', 'date', 'start']) {
      data[key] = typeof input?.[key] === 'string' ? input[key].trim() : '';
    }
    const { name, email, phone, message } = data;
    if (name.length < 2 || name.length > 80 || /[\r\n]/.test(name)) return { error: 'Въведи своето име.' };
    if (email.length > 120 || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
      return { error: 'Въведи валиден имейл адрес.' };
    }
    if (kind === 'booking') {
      if (!/^\+?[0-9() .-]{7,25}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) {
        return { error: 'Въведи валиден телефонен номер.' };
      }
      if (message.length > 500) return { error: 'Бележката може да е до 500 знака.' };
    } else if (message.length < 3 || message.length > 1500) {
      return { error: 'Въведи съобщение от 3 до 1500 знака.' };
    }
    return { data };
  }
  function validate(kind, input) {
    const result = validateDetails(kind, input);
    if (kind === 'booking' && result.data &&
        (!/^\d{4}-\d\d-\d\d$/.test(result.data.date) || !/^\d\d:\d\d$/.test(result.data.start))) {
      return { error: 'Избери ден и час.' };
    }
    return result;
  }
  function receiptRows(data, settings = defaults) {
    return [
      'Мъжко подстригване при Ангел Корцалов · Kortsalov Studio',
      dayLabel(data.date), (data.cal ? data.start + ' – ' + data.end : range(data.start)) + ' ч. (българско време)',
      addressOf(settings), data.cal ? data.duration + ' минути · ' + price + ' €/час' : minutes + ' минути · ' + price + ' €',
      ...(settings.phone ? ['Телефон на салона: ' + settings.phone] : []),
      '', 'Клиент: ' + data.name, 'Телефон: ' + data.phone, 'Имейл: ' + data.email
    ];
  }
  function letter(kind, data, settings = defaults, previous = '') {
    const { name, email, phone, message, date, start } = data;
    if (kind === 'contact') {
      return { subject: 'Ново съобщение от сайта', text: [name, email, '', message].join('\n') };
    }
    const subject = (kind === 'cancel' ? 'Отменен час' : previous ? 'Променен час' : 'Заявка за подстригване') + ' · ' + displayDate(date) + ' · ' + start;
    const text = [
      ...receiptRows(data, settings),
      ...(previous ? ['', 'Предишен час: ' + dayLabel(previous.slice(0, 10)) + ' · ' + previous.slice(11)] : []),
      ...(message ? ['', 'Бележка от клиента', message] : []),
      '', kind === 'cancel' ? 'Часът е освободен.' : 'Свържи се с клиента, за да потвърдиш часа.'
    ].join('\n');
    return { subject, text };
  }
  return { calendar, validate, validateDetails, letter, address, hoursLabel, dayLabel, weekday, shift, range, pad,
    defaults, addressOf, validateSettings, time, localNow, fits, dayNames, receiptRows, periodFor, timesFor, pausesFor, overlaps };
})();
