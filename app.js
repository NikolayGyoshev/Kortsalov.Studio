(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const all = selector => document.querySelectorAll(selector);
  const schedule = globalThis.StudioSchedule;
  const config = globalThis.STUDIO;
  for (const el of all('.cal-info')) el.hidden = !config.calEvent;
  for (const el of all('.internal-info')) el.hidden = Boolean(config.calEvent);
  const request = $('#request');
  const contact = $('#contact-form');
  const booking = $('#booking-form');
  const proceed = $('#proceed');
  const picker = $('#booking');
  const remember = $('#remember');
  const contactKey = 'ak-booking-contact';
  const monthLabel = new Intl.DateTimeFormat('bg-BG', { month: 'long', timeZone: 'UTC' });
  const capitalize = text => text[0].toUpperCase() + text.slice(1);
  const status = (message = '') => { $('#calendar-error').textContent = message; };
  const { api, getAvailability, storageKey, settingsKey } = globalThis.studioClient;
  let settings = schedule.defaults;
  let change;
  const move = $('#move');
  const occupiedMessage = 'Този час вече не е свободен. Избери друг час.';
  let availability, month, day, start, demo;
  let loading = false;
  let sending = false;
  $('#year').textContent = new Date().getFullYear();
  const provider = config.provider;
  const info = $('#information');
  const panels = { terms: 'Условия за записване', privacy: 'Поверителност', storage: 'Бисквитки и настройки' };
  for (const button of all('[data-info]')) {
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => {
      const id = button.dataset.info;
      $('#info-title').textContent = panels[id];
      for (const key of Object.keys(panels)) $('#' + key).hidden = key !== id;
      $('#provider').hidden = id === 'storage';
      $('#storage-message').textContent = '';
      if (!info.open) info.showModal();
      $('.info-body').scrollTop = 0;
      $('#info-title').focus({ preventScroll: true });
    };
  }
  $('#forget-theme').onclick = () => {
    try {
      localStorage.removeItem('ak-theme');
      $('#storage-message').textContent = 'Предпочитанието е изчистено. Текущият изглед остава до презареждане.';
    } catch { $('#storage-message').textContent = 'Изчисти данните за сайта от настройките на браузъра.'; }
  };
  for (const el of all('[data-provider]')) el.textContent = provider[el.dataset.provider];
  function displayProvider() {
    const table = $('#provider-details');
    table.replaceChildren();
    $('#provider-pending').hidden = Boolean(provider.name && provider.registeredAddress &&
      provider.email && settings.phone && settings.address);
    for (const [label, value] of [
      ['Име', provider.name], ['Регистрация', provider.registration], ['ДДС', provider.vat],
      ['Седалище и адрес', provider.registeredAddress], ['Салон', settings.address],
      ['Телефон', settings.phone], ['Имейл', provider.email],
      ['Лични данни', provider.privacyContact], ['Надзор', provider.supervision]
    ]) {
      if (!value) continue;
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      table.append(term, detail);
    }
  }
  function displaySettings() {
    displayProvider();
    $('#hours').textContent = schedule.hoursLabel(settings);
    all('[data-address]').forEach(el => { el.textContent = schedule.addressOf(settings); });
    $('#phone').textContent = settings.phone;
    $('#phone').href = 'tel:' + settings.phone.replace(/[^+\d]/g, '');
    $('#phone').parentElement.hidden = !settings.phone;
  }
  displaySettings();
  for (const src of config.aboutPhotos ?? []) {
    const img = new Image();
    img.src = src;
    img.alt = 'Ангел Корцалов в Kortsalov Studio';
    img.loading = 'lazy';
    $('.about-photos').append(img);
    $('.about-photos').hidden = false;
  }
  all('[data-minutes]').forEach(el => { el.textContent = config.minutes + ' мин'; });
  all('[data-price]').forEach(el => { el.textContent = config.price + ' €'; });
  if (config.calEvent) {
    $('.hero .specs [data-price]').textContent = config.price + ' €/час';
    $('.hero .specs [data-minutes]').hidden = true;
  }
  if (config.photos.length) {
    $('#image-privacy').hidden = false;
    $('.gallery-social').append($('.contact .socials').cloneNode(true));
    $('#gallery').hidden = false;
    $('nav a[href="#gallery"]').hidden = false;
    const viewer = $('#lightbox');
    const fullPhoto = viewer.querySelector('img');
    const count = config.photos.length;
    let active = 0;
    function setPhoto(img, photo) {
      img.src = photo.src;
      img.alt = photo.alt;
      img.style.objectPosition = '50% ' + (photo.position || '50%');
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const portrait = $('#portrait');
    const pause = $('#slide-pause');
    let slide = 0, playing = !reduced.matches, timer;
    const portraits = config.photos.map((photo, i) => {
      const img = new Image();
      img.fetchPriority = i === 0 ? 'high' : 'low';
      setPhoto(img, photo);
      img.style.setProperty('--zoom', photo.coverZoom || photo.zoom || 1);
      if (photo.focus) img.style.transformOrigin = photo.focus + ' 50%';
      portrait.append(img);
      return img;
    });
    const meter = $('.slide-meter');
    const steps = config.photos.map((photo, i) => {
      const step = document.createElement('button');
      step.type = 'button';
      const thumb = new Image();
      setPhoto(thumb, photo);
      thumb.alt = '';
      step.append(thumb);
      step.setAttribute('aria-label', (i + 1) + '. ' + photo.title);
      step.onclick = () => { playback(false); showSlide(i); };
      meter.append(step);
      return step;
    });
    function showSlide(index) {
      slide = (index + count) % count;
      portraits.forEach((img, i) => {
        img.classList.toggle('active', i === slide);
        img.setAttribute('aria-hidden', String(i !== slide));
      });
      $('#slide-index').textContent = schedule.pad(slide + 1);
      steps.forEach((step, i) => step.setAttribute('aria-pressed', String(i === slide)));
      $('#slide-title').textContent = config.photos[slide].title || config.photos[slide].alt;
    }
    function playback(on) {
      playing = on;
      $('.art').classList.toggle('playing', on);
      clearInterval(timer);
      pause.setAttribute('aria-label', on ? 'Спри автоматичната смяна' : 'Пусни автоматичната смяна');
      pause.querySelector('path').setAttribute('d', on ? 'M8 5v14m8-14v14' : 'M7 4v16l12-8Z');
      if (on && count > 1) timer = setInterval(() => {
        if (!document.hidden && !viewer.open && portrait.getBoundingClientRect().bottom > 0) showSlide(slide + 1);
      }, 6000);
    }
    $('.slides').hidden = count < 2;
    $('#slide-count').textContent = schedule.pad(count);
    $('#slide-prev').onclick = () => { playback(false); showSlide(slide - 1); };
    $('#slide-next').onclick = () => { playback(false); showSlide(slide + 1); };
    pause.onclick = () => playback(!playing);
    reduced.addEventListener('change', () => { if (reduced.matches) playback(false); });
    showSlide(0);
    playback(playing);
    function showPhoto(index) {
      active = (index + count) % count;
      const photo = config.photos[active];
      setPhoto(fullPhoto, photo);
      if (viewer.open && !reduced.matches) fullPhoto.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 300 });
      $('#photo-count').textContent = (active + 1) + ' / ' + count;
      $('#photo-caption').textContent = photo.alt;
    }
    config.photos.forEach((photo, index) => {
      const button = document.createElement('button');
      const img = new Image();
      img.loading = 'lazy';
      setPhoto(img, photo);
      if (photo.zoom) button.style.setProperty('--zoom', photo.zoom);
      button.setAttribute('aria-haspopup', 'dialog');
      const caption = document.createElement('span');
      caption.textContent = photo.title || photo.alt;
      caption.setAttribute('aria-hidden', 'true');
      button.append(img, caption);
      button.onclick = () => {
        showPhoto(index);
        viewer.showModal();
      };
      $('.photos').append(button);
    });
    setupReel($('.photos'), viewer, reduced);
    const enlarge = document.createElement('button');
    enlarge.className = 'enlarge';
    enlarge.setAttribute('aria-label', 'Увеличи снимката');
    enlarge.setAttribute('aria-haspopup', 'dialog');
    enlarge.onclick = () => { showPhoto(slide); viewer.showModal(); };
    portrait.append(enlarge);
    let origin;
    portrait.addEventListener('touchstart', event => {
      origin = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    portrait.addEventListener('touchend', event => {
      if (!origin || event.touches.length) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - origin.clientX;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(end.clientY - origin.clientY)) {
        playback(false);
        showSlide(slide + (dx < 0 ? 1 : -1));
      }
    }, { passive: true });
    $('#photo-prev').hidden = $('#photo-next').hidden = count === 1;
    $('#photo-prev').onclick = () => showPhoto(active - 1);
    $('#photo-next').onclick = () => showPhoto(active + 1);
    viewer.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft') showPhoto(active - 1);
      if (event.key === 'ArrowRight') showPhoto(active + 1);
    });
    let touch;
    fullPhoto.addEventListener('touchstart', event => {
      touch = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    fullPhoto.addEventListener('touchend', event => {
      if (!touch) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - touch.clientX;
      const dy = end.clientY - touch.clientY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showPhoto(active + (dx < 0 ? 1 : -1));
      touch = null;
    });
  } else {
    $('.art').classList.add('studio-mark');
    $('.art').setAttribute('aria-hidden', 'true');
    $('#portrait').append($('.brand img').cloneNode());
  }

  function setupReel(row, viewer, reduced) {
    const items = [...row.children];
    const pause = $('#reel-pause');
    let step, offset = 0, target = 0, automatic = !reduced.matches;
    let drag, hovering = false, running = false, visible = false, frame, last;
    function playback(on) {
      automatic = on;
      pause.setAttribute('aria-label', on ? 'Спри движението' : 'Пусни движението');
      pause.querySelector('path').setAttribute('d', on ? 'M8 5v14m8-14v14' : 'M7 4v16l12-8Z');
      wake();
    }
    // Keep the original buttons and their keyboard order while wrapping offscreen photos.
    function paint() {
      const length = step * items.length;
      for (const [i, item] of items.entries()) {
        const x = i * step - offset;
        const shift = -offset - Math.floor((x + step) / length) * length;
        item.style.transform = 'translateX(' + shift + 'px)';
      }
    }
    function wake() {
      if (running && visible && !frame) frame = requestAnimationFrame(tick);
    }
    function tick(now) {
      frame = null;
      const dt = Math.min(50, now - (last || now));
      last = now;
      if (!running || !visible || drag || viewer.open) return;
      if (Math.abs(target - offset) > .3) {
        offset += (target - offset) * (1 - Math.exp(-dt / 85));
      } else if (automatic && !hovering && !row.matches(':focus-within')) {
        target = offset = (target + dt * .033) % (step * items.length);
      } else {
        offset = target;
        paint();
        return;
      }
      paint();
      wake();
    }
    function resize() {
      cancelAnimationFrame(frame);
      frame = null;
      const next = items[0].getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap);
      if (!next) return;
      offset = target = step ? offset / step * next : 0;
      step = next;
      running = (items.length - 1) * step >= row.clientWidth;
      $('.reel-tools').hidden = !running;
      row.classList.toggle('manual', !running);
      if (!running) return items.forEach(item => item.style.removeProperty('transform'));
      paint();
      wake();
    }
    function go(index) {
      playback(false);
      target = index * step;
      if (reduced.matches) { offset = target; paint(); }
    }
    $('#reel-prev').onclick = () => go(Math.ceil(target / step - .01) - 1);
    $('#reel-next').onclick = () => go(Math.floor(target / step + .01) + 1);
    pause.onclick = () => playback(!automatic);
    reduced.addEventListener('change', () => playback(!reduced.matches));
    row.onpointerenter = e => { hovering = e.pointerType === 'mouse'; };
    row.onpointerleave = () => { hovering = false; wake(); };
    viewer.addEventListener('close', wake);
    row.onfocusout = wake;
    row.onfocusin = e => {
      if (!running || !e.target.matches(':focus-visible')) return;
      row.scrollLeft = 0;
      const bounds = e.target.getBoundingClientRect(), view = row.getBoundingClientRect();
      if (bounds.left < view.left || bounds.right > view.right) {
        target = offset = items.indexOf(e.target) * step;
        paint();
      }
    };
    row.onpointerdown = e => {
      if (running && e.isPrimary && e.button === 0) drag = { x:e.clientX, start:offset };
    };
    row.ondragstart = e => e.preventDefault();
    row.onpointermove = e => {
      if (!drag || !e.isPrimary || Math.abs(drag.x - e.clientX) < 6) return;
      row.setPointerCapture(e.pointerId);
      target = offset = drag.start + drag.x - e.clientX;
      paint();
    };
    row.onpointerup = row.onpointercancel = row.onlostpointercapture = () => { drag = null; wake(); };
    row.addEventListener('pointerleave', e => { if (!row.hasPointerCapture(e.pointerId)) drag = null; });
    playback(automatic);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      wake();
    }).observe(row);
    new ResizeObserver(resize).observe(row);
  }

  function menu(open) {
    $('#nav').classList.toggle('open', open);
    $('.menu').setAttribute('aria-expanded', String(open));
  }
  $('.menu').onclick = () => menu(!$('#nav').classList.contains('open'));
  document.addEventListener('click', event => {
    if (!event.target.closest('.menu')) menu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('#nav').classList.contains('open')) {
      menu(false);
      $('.menu').focus();
    }
  });
  function updateNav() {
    for (const link of all('nav a')) {
      if (link.hash === (location.hash || '#home')) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  window.addEventListener('hashchange', updateNav);
  updateNav();
  for (const dialog of all('dialog')) {
    dialog.querySelectorAll('.close').forEach(button => { button.onclick = () => dialog.close(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
  }

  function storageMessage(message) {
    $('#remember-status').textContent = message;
    $('#remember-status').hidden = !message;
  }
  function openDetails() {
    if (sending || request.open) return;
    booking.reset();
    booking.querySelector('.error').textContent = '';
    storageMessage('');
    remember.disabled = false;
    try {
      const saved = JSON.parse(localStorage.getItem(contactKey));
      if (saved && ['name','phone','email'].every(k => typeof saved[k] === 'string')) {
        for (const k of ['name','phone','email']) booking.elements[k].value = saved[k];
        remember.checked = true;
      }
    } catch {
      remember.disabled = true;
      storageMessage('Този браузър не позволява запомняне. Можеш да продължиш без него.');
    }
    stopChange();
    request.showModal();
  }
  remember.onchange = () => {
    if (remember.checked) return storageMessage('');
    try {
      localStorage.removeItem(contactKey);
      storageMessage('Данните няма да се запазят за следващия път.');
    } catch { storageMessage('Изчисти запазените данни от настройките на браузъра.'); }
  };
  for (const link of all('a[href="#booking"]')) {
    if (config.calEvent) {
      link.href = config.calEvent;
      link.rel = 'noreferrer';
      link.onclick = () => menu(false);
      continue;
    }
    link.setAttribute('aria-haspopup', 'dialog');
    link.onclick = event => {
      event.preventDefault();
      menu(false);
      openDetails();
    };
  }
  function openCalendar() {
    $('#back-details').hidden = Boolean(change);
    if (!picker.open) picker.showModal();
    picker.scrollTop = 0;
  }
  $('#back-details').onclick = () => {
    picker.close();
    request.showModal();
  };
  booking.onsubmit = event => {
    event.preventDefault();
    const result = schedule.validateDetails('booking', Object.fromEntries(new FormData(booking)));
    booking.querySelector('.error').textContent = result.error || '';
    if (result.error) return;
    if (remember.checked) {
      const { name, phone, email } = result.data;
      try { localStorage.setItem(contactKey, JSON.stringify({ name, phone, email })); }
      catch {
        remember.checked = false;
        storageMessage('Запомнянето не е достъпно. Натисни отново, за да продължиш без него.');
        return;
      }
    }
    request.close();
    openCalendar();
    refresh();
  };
  function firstDay() {
    return Object.keys(availability.slots).find(date => date.startsWith(month));
  }
  function renderCalendar() {
    const first = month + '-01';
    const [year, num] = month.split('-').map(Number);
    $('#month-label').textContent = capitalize(monthLabel.format(new Date(first))) + ' ' + year;
    $('#prev-month').disabled = month <= availability.today.slice(0, 7);
    $('#next-month').disabled = month >= availability.until.slice(0, 7);
    const days = $('.days');
    days.replaceChildren();
    const count = new Date(Date.UTC(year, num, 0)).getUTCDate();
    for (let i = 1; i <= count; i++) {
      const date = month + '-' + schedule.pad(i);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = i;
      button.dataset.date = date;
      button.disabled = !availability.slots[date];
      button.setAttribute('aria-label', schedule.dayLabel(date));
      button.setAttribute('aria-pressed', String(date === day));
      if (i === 1) button.style.gridColumnStart = schedule.weekday(first) + 1;
      if (date === availability.today) button.setAttribute('aria-current', 'date');
      button.onclick = () => {
        if (date === day) return;
        day = date;
        start = undefined;
        days.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        status();
        renderTimes();
      };
      days.append(button);
    }
    renderTimes();
  }
  function renderTimes() {
    $('#summary-time').textContent = start ? schedule.range(start) : '';
    proceed.textContent = change ? 'Продължи' : demo ? 'Преглед на заявката' : 'Изпрати заявка';
    $('#selected-day').textContent = day ? schedule.dayLabel(day, false) : 'Няма свободни часове за този месец.';
    const times = $('.times');
    times.replaceChildren();
    for (const value of availability.slots[day] || []) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value;
      button.setAttribute('aria-pressed', String(value === start));
      button.onclick = () => {
        start = value;
        $('#summary-time').textContent = schedule.range(start);
        times.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        status();
        proceed.disabled = false;
      };
      times.append(button);
    }
    proceed.disabled = !start;
  }
  function moveMonth(step) {
    const [year, num] = month.split('-').map(Number);
    month = new Date(Date.UTC(year, num - 1 + step, 1)).toISOString().slice(0, 7);
    day = firstDay();
    start = undefined;
    status();
    renderCalendar();
  }
  $('#prev-month').onclick = () => moveMonth(-1);
  $('#next-month').onclick = () => moveMonth(1);
  $('#reset-demo').onclick = () => {
    studioClient.reset();
    stopChange();
    month = day = start = undefined;
    refresh();
  };
  const slotLabel = slot => schedule.dayLabel(slot.slice(0, 10)) + ' · ' + schedule.range(slot.slice(11));
  function stopChange() {
    change = undefined;
    $('#change-info').hidden = true;
    start = undefined;
    if (availability) renderTimes();
    status();
  }
  $('#stop-change').onclick = () => { stopChange(); picker.close(); };
  function beginChange(info) {
    change = info;
    $('#change-info').hidden = false;
    $('#change-old').textContent = slotLabel(info.slot);
    start = undefined;
    month = info.slot.slice(0, 7);
    day = availability.slots[info.slot.slice(0, 10)] ? info.slot.slice(0, 10) : firstDay();
    status();
    renderCalendar();
    openCalendar();
  }
  $('#confirm-move').onclick = async () => {
    if (!change || sending) return;
    const old = change;
    const next = day + ' ' + start;
    sending = $('#confirm-move').disabled = true;
    try {
      const result = await api('move', { slot: old.slot, token: old.token, date: day, start });
      move.close();
      picker.close();
      stopChange();
      $('#result-type').textContent = 'Резервация';
      $('#result-title').textContent = 'Часът е променен';
      $('#result-copy').textContent = demo ? 'Промяната е само в този браузър.' :
        result.receipt === false ? 'Грешка при изпращането на разписката. Новият час е запазен.' :
        availability.testing ? 'Новата разписка е изпратена до тестовия адрес.' : 'Изпратихме нова разписка по имейл.';
      $('#preview').textContent = 'Предишен час\n' + slotLabel(old.slot) + '\n\nНов час\n' + slotLabel(next) + '\n' + schedule.addressOf(settings);
      setDemoMove(demo ? next : null);
      $('#result').showModal();
    } catch (error) {
      if (error.status === 409 || error.status === 410) {
        move.close();
        if (error.status === 410) { stopChange(); picker.close(); openDetails(); booking.querySelector('.error').textContent = error.message; }
        status(error.message);
      } else $('#move .error').textContent = error.message;
    } finally {
      sending = $('#confirm-move').disabled = false;
      refresh();
    }
  };
  function setDemoMove(slot) {
    $('#demo-move').hidden = !slot;
    $('#demo-move').onclick = () => {
      $('#result').close();
      beginChange({ slot });
    };
  }
  async function refresh() {
    if (loading || move.open || sending) return;
    loading = true;
    try {
      const updated = await getAvailability();
      if (move.open || sending) return;
      const changed = !availability || JSON.stringify(updated) !== JSON.stringify(availability);
      availability = updated;
      if (demo !== updated.demo) {
        contact.querySelector('[type=submit]').firstChild.textContent = updated.demo ? 'Преглед на съобщението ' : 'Изпрати съобщение ';
      }
      demo = updated.demo;
      settings = updated.settings;
      displaySettings();
      all('.testing').forEach(el => { el.hidden = !updated.testing; });
      all('.demo-notice, #demo-schedule').forEach(el => { el.hidden = !demo; });
      $('.live-notice').hidden = demo || updated.testing;
      $('#reset-demo').hidden = !studioClient.changed();
      if (!month || month < updated.today.slice(0, 7) || month > updated.until.slice(0, 7)) {
        month = (Object.keys(updated.slots)[0] || updated.today).slice(0, 7);
      }
      const conflict = start && !updated.slots[day]?.includes(start);
      if (conflict) start = undefined;
      if (!updated.slots[day]) day = firstDay();
      if (changed) renderCalendar();
      if (conflict) status(occupiedMessage);
      else if ($('#retry')) status();
    } catch {
      status('Не успях да заредя графика. ');
      const retry = document.createElement('button');
      retry.textContent = 'Опитай отново';
      retry.className = 'text-btn';
      retry.id = 'retry';
      retry.onclick = refresh;
      $('#calendar-error').append(retry);
    } finally { loading = false; }
  }
  proceed.onclick = () => {
    if (!start) return;
    if (change) {
      $('#before').textContent = slotLabel(change.slot);
      $('#after').textContent = slotLabel(day + ' ' + start);
      $('#move .error').textContent = '';
      move.showModal();
      return;
    }
    submit(booking);
  };
  function showResult(kind, data, receipt) {
    const isBooking = kind === 'booking';
    const letter = schedule.letter(kind, data, settings);
    $('#result-type').textContent = 'Kortsalov Studio';
    $('#result-title').textContent = demo ? (isBooking ? 'Твоята разписка' : 'Писмото до Ангел') : isBooking ? 'Заявката е изпратена' : 'Благодаря ти!';
    $('#result-copy').textContent = demo
      ? 'Това е преглед. Не е изпратен имейл' + (isBooking ? ' и няма реална резервация.' : '.')
      : receipt === false ? 'Часът е запазен, но разписката не беше изпратена. Свържи се с Ангел за нов линк.' :
        availability.testing ? 'Писмата са изпратени само до тестовия адрес.' :
        isBooking ? 'Провери пощата си за разписката с личен линк. Ангел ще се свърже с теб за потвърждение.' : 'Съобщението е изпратено до Ангел.';
    $('#preview').textContent = demo ? (isBooking ? schedule.receiptRows(data, settings).join('\n') : letter.subject + '\n\n' + letter.text) : isBooking
      ? [schedule.dayLabel(data.date), schedule.range(data.start) + ' ч.', schedule.addressOf(settings), config.minutes + ' мин · ' + config.price + ' €'].join('\n') : '';
    setDemoMove(demo && isBooking ? data.date + ' ' + data.start : null);
    $('#result').showModal();
  }
  async function submit(form) {
    if (sending) return;
    const kind = form === booking ? 'booking' : 'contact';
    const error = form === booking ? $('#calendar-error') : form.querySelector('.error');
    const submitButton = form === booking ? proceed : form.querySelector('[type=submit]');
    const fields = Object.fromEntries(new FormData(form));
    if (kind === 'booking') Object.assign(fields, { date: day, start });
    const { data, error: validation } = schedule.validate(kind, fields);
    if (validation || demo === undefined) {
      error.textContent = validation || 'Изчакай връзката със сървъра и опитай отново.';
      return;
    }
    error.textContent = '';
    sending = submitButton.disabled = true;
    form.setAttribute('aria-busy', 'true');
    const original = submitButton.innerHTML;
    submitButton.textContent = demo ? 'Подготовка…' : 'Изпращане…';
    try {
      let conflict = false, receipt;
      try { receipt = (await api(kind, data)).receipt; }
      catch (failure) {
        if (failure.status === 409) conflict = true;
        else if (failure.status) { error.textContent = failure.message; return; }
        else throw failure;
      }
      if (kind === 'booking') {
        start = undefined;
        renderTimes();
      }
      if (conflict) { status(occupiedMessage); return; }
      if (form === booking) picker.close();
      form.reset();
      showResult(kind, data, receipt);
    } catch {
      error.textContent = 'Връзката прекъсна. Провери дали заявката е получена, преди да опиташ пак.';
    } finally {
      sending = false;
      submitButton.disabled = form === booking && !start;
      form.removeAttribute('aria-busy');
      submitButton.innerHTML = original;
      if (kind === 'booking') refresh();
    }
  }
  contact.onsubmit = event => { event.preventDefault(); submit(contact); };
  async function checkLink() {
    if (location.hash === '#booking') {
      history.replaceState(null, '', location.pathname + location.search);
      if (config.calEvent) return location.replace(config.calEvent);
      openDetails();
      return;
    }
    if (!location.hash.startsWith('#change=') || !availability) return;
    const linkToken = location.hash.slice(8);
    history.replaceState(null, '', location.pathname + location.search);
    stopChange();
    try {
      const { slot } = await api('inspect', { token: linkToken });
      beginChange({ slot, token: linkToken });
    } catch (error) { openDetails(); booking.querySelector('.error').textContent = error.message; }
  }
  window.addEventListener('hashchange', checkLink);
  refresh().then(checkLink);
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('storage', e => {
    if (demo && [settingsKey, storageKey].includes(e.key)) refresh();
  });
})();
