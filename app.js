(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const all = selector => document.querySelectorAll(selector);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tools = $('.barber-tools');
  const silk = tools.querySelector('.silk');
  // Keep the same Bézier segments in every pose so the browser can interpolate them.
  function strands(bend) {
    let path = '';
    for (let i = 0; i < 32; i++) {
      const t = i / 31;
      const sweep = bend * Math.sin(t * Math.PI);
      path += `M-50 ${320 + 104*t + bend}
        C135 ${-35 + 270*t + sweep}, 216 ${510 - 360*t - bend}, 390 ${232 + 58*t + sweep}
        S550 ${20 + 315*t + bend}, 700 ${84 + 50*t - bend}`;
    }
    return path;
  }
  silk.setAttribute('d', strands(0));
  for (const [name,bend] of [['from',-65],['to',65]]) {
    silk.style.setProperty('--'+name, 'path("' + strands(bend).replace(/\s+/g,' ') + '")');
  }
  new IntersectionObserver(([entry]) => {
    tools.classList.toggle('offscreen', !entry.isIntersecting);
  }).observe(tools);

  if (matchMedia('(hover:hover) and (pointer:fine)').matches) {
    const hero = $('.hero');
    hero.addEventListener('pointermove', event => {
      if (reducedMotion.matches) return;
      const rect = hero.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - .5;
      const y = (event.clientY - rect.top) / rect.height - .5;
      tools.style.setProperty('--tilt', `rotateX(${-y * 12}deg) rotateY(${x * 16}deg)`);
    });
    hero.addEventListener('pointerleave', () => tools.style.removeProperty('--tilt'));
  }
  function animatePress(event) {
    if (reducedMotion.matches || event.button !== 0 || (event.type === 'pointerdown' && !event.isPrimary)) return;
    const control = event.target.closest('button:enabled, a[href], [role="button"]');
    if (!control || control.matches('[aria-disabled="true"]')) return;
    const previous = control.getAnimations().find(animation => animation.id === 'button-press');
    const start = previous ? getComputedStyle(control).scale : '1';
    previous?.cancel();
    control.animate([
      { scale: start, easing: 'ease-out' },
      { scale: control.offsetWidth < 90 ? '0.93' : '0.97', offset: 0.3, easing: 'cubic-bezier(.2,.8,.25,1)' },
      { scale: '1' }
    ], { id: 'button-press', duration: 300 });
  }
  if (document.documentElement.hasAttribute('data-button-motion')) {
    document.addEventListener('pointerdown', animatePress, true);
    // Keyboard and assistive technology clicks have no preceding pointer press.
    document.addEventListener('click', event => { if (!event.detail) animatePress(event); }, true);
  }
  const schedule = globalThis.StudioSchedule;
  const config = globalThis.STUDIO;
  const cal = globalThis.calCalendar;
  const range = (date, time) => cal && availability?.intervals?.[date + ' ' + time]
    ? time + ' – ' + availability.intervals[date + ' ' + time].end : schedule.range(time);
  for (const el of all('.cal-info')) el.hidden = !config.calEvent;
  for (const el of all('.internal-info')) el.hidden = Boolean(config.calEvent);
  if (config.calSync) {
    $('#cal-copy').textContent = 'След потвърждение сайтът съхранява часа и данните за контакт за управление на резервацията и изпращане на личен линк. Записите се изчистват до два дни след часа.';
    $('#cal-instructions').textContent = 'Избери „Пренасрочване“ или „Отказ“ в последния имейл от Kortsalov Studio и потвърди на сайта.';
  }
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
  const portfolio = $('.portfolio');
  const galleryUrl = portfolio.querySelector('a').href;
  for (const [index, photo] of config.photos.slice(0, 4).entries()) {
    const link = document.createElement('a');
    link.href = galleryUrl + '#photo-' + (index + 1);
    const img = new Image();
    img.loading = 'lazy';
    img.src = photo.src;
    img.alt = photo.alt;
    img.style.objectPosition = '50% ' + (photo.position || '50%');
    link.append(img);
    $('.portfolio-grid').append(link);
  }
  portfolio.hidden = !config.photos.length;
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
  if (config.calEvent) $('.hero .specs [data-minutes]').hidden = true;
  $('#image-privacy').hidden = !config.photos.length && !config.aboutPhotos?.length;

  function setupReel(row, viewer, reduced) {
    const originals = [...row.children];
    const items = [...originals];
    let step, offset = 0, target = 0;
    let drag, hovering = false, running = false, visible = false, frame, last;
    // Keep the trailing edge filled as the first card moves out of view.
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
      if (!running || !visible || drag || viewer.open || fullReview.open) return;
      if (Math.abs(target - offset) > .3) {
        offset += (target - offset) * (1 - Math.exp(-dt / 85));
      } else if (!reduced.matches && !hovering && !row.querySelector(':focus-visible')) {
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
      for (const copy of items.splice(originals.length)) copy.remove();
      for (const card of originals) {
        const quote = card.querySelector('blockquote');
        const more = card.querySelector('button');
        more.hidden = true;
        more.hidden = quote.scrollHeight <= quote.clientHeight + 1;
      }
      running = !reduced.matches;
      row.classList.toggle('manual', !running);
      if (!running) return items.forEach(item => item.style.removeProperty('transform'));
      row.scrollLeft = 0;
      while ((items.length - 1) * step < row.clientWidth) {
        for (const original of originals) {
          const copy = original.cloneNode(true);
          copy.removeAttribute('tabindex');
          copy.querySelector('button').tabIndex = -1;
          copy.setAttribute('aria-hidden', 'true');
          row.append(copy);
          items.push(copy);
        }
      }
      paint();
      wake();
    }
    reduced.addEventListener('change', resize);
    row.onpointerenter = e => { hovering = e.pointerType === 'mouse'; };
    row.onpointerleave = () => { hovering = false; wake(); };
    viewer.addEventListener('close', wake);
    fullReview.addEventListener('close', wake);
    row.onfocusout = wake;
    row.onfocusin = e => {
      if (!running || !e.target.matches(':focus-visible')) return;
      const card = e.target.closest('figure');
      row.scrollLeft = 0;
      const bounds = e.target.getBoundingClientRect(), view = row.getBoundingClientRect();
      if (bounds.left < view.left || bounds.right > view.right) {
        target = offset = items.indexOf(card) * step;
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
    const endDrag = e => { if (!row.hasPointerCapture(e.pointerId)) drag = null; };
    row.addEventListener('pointerleave', endDrag);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      wake();
    });
    const sizing = new ResizeObserver(resize);
    visibility.observe(row);
    sizing.observe(row);
    return () => {
      running = false;
      cancelAnimationFrame(frame);
      visibility.disconnect();
      sizing.disconnect();
      reduced.removeEventListener('change', resize);
      viewer.removeEventListener('close', wake);
      fullReview.removeEventListener('close', wake);
      row.removeEventListener('pointerleave', endDrag);
    };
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
  const navSections = [...all('#nav a[href^="#"]')].map(link => [link, $(link.hash)]);
  function updateNav() {
    const marker = Math.max(90, innerHeight * .3);
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const current = navSections.findLast(([, section]) => section.getBoundingClientRect().top <= marker || atEnd);
    for (const [link] of navSections) {
      if (link === current?.[0]) {
        if (!link.hasAttribute('aria-current')) link.setAttribute('aria-current','location');
      } else link.removeAttribute('aria-current');
    }
  }
  window.addEventListener('scroll', updateNav, {passive:true});
  window.addEventListener('resize', updateNav);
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
    link.setAttribute('aria-haspopup', 'dialog');
    link.onclick = event => {
      event.preventDefault();
      menu(false);
      openDetails();
    };
  }
  function openCalendar() {
    $('#back-details').hidden = Boolean(change);
    $('#reservation-title').textContent = change ? 'Избери нов ден и час' : 'Избери ден и час';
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
    $('#summary-time').textContent = start ? range(day,start) : '';
    proceed.textContent = change ? 'Продължи' : cal ? 'Запази в Cal.com' : demo ? 'Преглед на заявката' : 'Изпрати заявка';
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
        $('#summary-time').textContent = range(day,start);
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
    if (!availability || !month) return;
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
  const slotLabel = slot => {
    const time = slot.slice(11);
    const end = change?.cal && slot === change.slot ? change.end : availability?.intervals?.[slot]?.end;
    return schedule.dayLabel(slot.slice(0,10)) + ' · ' + (end ? time + ' – ' + end : schedule.range(time));
  };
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
    const dates = Object.keys(availability.slots);
    const originalMonth = info.slot.slice(0, 7);
    month = dates.some(date => date.startsWith(originalMonth)) ? originalMonth :
      (dates[0] || availability.today).slice(0, 7);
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
      const summary = 'Предишен час\n' + slotLabel(old.slot) + '\n\nНов час\n' + slotLabel(next) + '\n' + schedule.addressOf(settings);
      const result = await api('move', { slot: old.slot, token: old.token, date: day, start, end:availability.intervals?.[next]?.end });
      move.close();
      picker.close();
      stopChange();
      $('#result-type').textContent = 'Резервация';
      $('#result-title').textContent = result.pending ? 'Промяната очаква потвърждение' : 'Часът е променен';
      $('#result-copy').textContent = config.calPreview ? 'Пробна промяна. Отвори отново пробния имейл, за да видиш новия час.' :
        result.pending ? 'Провери имейла си за потвърждение от Cal.com.' : demo ? 'Промяната е само в този браузър.' :
        result.receipt === false ? 'Грешка при изпращането на разписката. Новият час е запазен.' :
        availability.testing ? 'Новата разписка е изпратена до тестовия адрес.' : 'Изпратихме нова разписка по имейл.';
      $('#preview').textContent = summary;
      setDemoMove(demo ? next : null);
      $('#result').showModal();
    } catch (error) {
      if (error.status === 409 || error.status === 410) {
        move.close();
        if (error.status === 410) return changeError(error);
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
  const feedback = $('#feedback');
  const reviewDialog = $('#review-dialog');
  const fullReview = $('#full-review');
  $('#review-list').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const content = button.closest('figure').querySelectorAll('span,blockquote,figcaption');
    fullReview.querySelector('figure').replaceChildren(...Array.from(content, el => el.cloneNode(true)));
    fullReview.showModal();
  };
  const reviewButton = feedback.querySelector('[type=submit]');
  $('#write-review').onclick = () => {
    $('#review-status').textContent = '';
    reviewDialog.showModal();
  };
  let reviewMode, lastReviews, stopReel;
  function displayReviews({reviews = [], demo}) {
    if (reviewMode === undefined) {
      reviewMode = demo;
      reviewButton.disabled = false;
      if (demo) {
        $('#review-hint').textContent = 'Демо режим. Отзивът се пази само в този браузър. Можеш да го одобриш или изтриеш в „Управление“ → „Отзиви“.';
        reviewButton.textContent = 'Запази пробен отзив';
      }
    }
    if (lastReviews === JSON.stringify(reviews)) return;
    lastReviews = JSON.stringify(reviews);
    stopReel?.();
    const row = $('#review-list');
    row.scrollLeft = 0;
    row.replaceChildren(...reviews.map(({author,rating,comment}) => {
      const card = document.createElement('figure');
      card.tabIndex = 0;
      const score = document.createElement('span');
      score.textContent = '★'.repeat(rating) + '☆'.repeat(5-rating);
      score.setAttribute('aria-label', rating + ' от 5');
      const text = document.createElement('blockquote');
      text.textContent = '„' + comment + '“';
      const name = document.createElement('figcaption');
      name.textContent = author;
      const more = document.createElement('button');
      more.type = 'button';
      more.hidden = true;
      more.textContent = 'Прочети целия отзив';
      more.setAttribute('aria-haspopup','dialog');
      card.append(score,text,more,name);
      return card;
    }));
    if (reviews.length) stopReel = setupReel(row,reviewDialog,matchMedia('(prefers-reduced-motion: reduce)'));
  }
  feedback.onsubmit = async event => {
    event.preventDefault();
    if (reviewButton.disabled) return;
    const error = feedback.querySelector('.error');
    const data = Object.fromEntries(new FormData(feedback));
    data.author = data.author.trim();
    data.comment = data.comment.trim();
    data.rating = Number(data.rating);
    if (!data.author || data.comment.length < 5) {
      error.textContent = 'Добави име и отзив с поне 5 знака.';
      return;
    }
    reviewButton.disabled = true;
    error.textContent = '';
    try {
      await api('review',data);
      feedback.reset();
      reviewDialog.close();
      $('#review-status').textContent = reviewMode ? 'Пробният отзив чака одобрение в „Управление“.' : 'Благодаря! Отзивът ти очаква одобрение.';
    } catch (failure) { error.textContent = failure.message; }
    finally { reviewButton.disabled = false; }
  };
  async function refresh() {
    if (loading || move.open || sending) return;
    loading = true;
    try {
      let updated = await getAvailability();
      showManagement(updated.canManage);
      displayReviews(updated);
      if (cal && (!change || change.cal)) {
        demo = updated.demo;
        contact.querySelector('[type=submit]').firstChild.textContent = demo ? 'Преглед на съобщението' : 'Изпрати съобщение';
        $('.live-notice').hidden = true;
        $('#demo-schedule').hidden = true;
        if (!picker.open) {
          settings = updated.settings;
          displaySettings();
          if (/^#(change|cancel)=/.test(location.hash)) availability = updated;
          return;
        }
        if (!availability) status('Зареждане на свободните часове…');
        updated = { ...updated, ...await cal.load() };
        if (!availability) status();
      }
      if (move.open || sending) return;
      const changed = !availability || JSON.stringify(updated) !== JSON.stringify(availability);
      availability = updated;
      if (demo !== updated.demo) {
        contact.querySelector('[type=submit]').firstChild.textContent = updated.demo ? 'Преглед на съобщението ' : 'Изпрати съобщение ';
      }
      demo = updated.demo;
      settings = updated.settings;
      displaySettings();
      all('.testing').forEach(el => { el.hidden = !updated.testing || (cal && !contact.contains(el)); });
      all('.demo-notice, #demo-schedule').forEach(el => { el.hidden = !demo || !!cal; });
      $('.live-notice').hidden = !!cal || demo || updated.testing;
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
      if (cal) {
        availability = null;
        start = undefined;
        proceed.disabled = true;
        $('.days').replaceChildren();
        $('.times').replaceChildren();
        $('#summary-time').textContent = '';
      }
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
    submitButton.textContent = demo && !(cal && form === booking) ? 'Подготовка…' : 'Изпращане…';
    try {
      let conflict = false, receipt;
      try {
        if (cal && kind === 'booking') {
          picker.inert = true;
          const result = await cal.book(data, availability.intervals[data.date + ' ' + data.start]);
          picker.close();
          $('#result-type').textContent = 'Kortsalov Studio · Cal.com';
          $('#result-title').textContent = result.status === 'accepted' ? 'Часът е запазен' : 'Заявката е изпратена';
          $('#result-copy').textContent = config.calSync && result.status === 'accepted'
            ? (availability.testing ? 'Разписката от студиото е предназначена за тестовия адрес.' :
              'Провери имейла си за разписката от Kortsalov Studio с личен линк за промяна.')
            : 'Провери имейла си за подробности от Cal.com.';
          $('#preview').textContent = schedule.dayLabel(data.date) + ' · ' + range(data.date,data.start);
          setDemoMove(null);
          start = undefined;
          form.reset();
          $('#result').showModal();
          return;
        }
        receipt = (await api(kind, data)).receipt;
      }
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
      picker.inert = false;
      sending = false;
      submitButton.disabled = form === booking && !start;
      form.removeAttribute('aria-busy');
      submitButton.innerHTML = original;
      if (kind === 'booking') refresh();
    }
  }
  contact.onsubmit = event => { event.preventDefault(); submit(contact); };
  function confirmCancellation(info, token) {
    const dialog = $('#cancel-visit');
    const confirm = $('#confirm-cancel');
    const controls = dialog.querySelectorAll('button');
    const message = dialog.querySelector('.error');
    $('#cancel-slot').textContent = schedule.dayLabel(info.slot.slice(0,10)) + ' · ' + info.slot.slice(11) + ' – ' + info.end;
    message.textContent = '';
    dialog.oncancel = event => { if (sending) event.preventDefault(); };
    dialog.onclose = () => { confirm.onclick = null; };
    confirm.onclick = async () => {
      if (sending) return;
      sending = true;
      controls.forEach(button => button.disabled = true);
      message.textContent = '';
      try {
        const result = await api('cancel', {slot:info.slot, token});
        if (!result.cancelled) throw new Error();
        dialog.close();
        $('#result-type').textContent = 'Резервация';
        $('#result-title').textContent = 'Часът е отменен';
        $('#result-copy').textContent = config.calPreview ? 'Отменена е само примерната резервация.' : 'Можеш да избереш нов час от календара.';
        $('#preview').textContent = $('#cancel-slot').textContent;
        setDemoMove(null);
        $('#result').showModal();
      } catch (error) {
        if (error.status === 410) {
          dialog.close();
          changeError(error);
        } else message.textContent = error.status ? error.message : 'Липсва потвърждение за отказ. Провери резервацията.';
      } finally {
        sending = false;
        controls.forEach(button => button.disabled = false);
      }
    };
    dialog.showModal();
    dialog.querySelector('.btn.close').focus();
  }
  function changeError(error) {
    picker.close();
    stopChange();
    $('#result-type').textContent = 'Промяна на резервация';
    $('#result-title').textContent = error.status === 410 ? 'Линкът вече не е активен' : 'Не успяхме да заредим резервацията';
    $('#result-copy').textContent = error.status === 410 ? 'Използвай последния имейл от студиото.' :
      'Отвори линка от имейла отново след малко.';
    $('#preview').textContent = '';
    setDemoMove(null);
    $('#result').showModal();
  }
  function showManagement(active) {
    if (!active) return $('#manage')?.remove();
    if ($('#manage')) return;
    const link = document.createElement('a');
    link.id = 'manage';
    link.href = '/admin.html';
    link.textContent = 'Управление';
    $('footer .info-links').append(link);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) showManagement(false);
  });
  let taps = 0, lastTap = 0;
  $('.topbar .brand').addEventListener('click', () => {
    const now = performance.now();
    taps = now - lastTap < 850 ? taps + 1 : 1;
    lastTap = now;
    if (taps < 5) return;
    taps = 0;
    if ($('#manage')) return location.assign('/admin.html');
    chooseAccess();
  });
  function chooseAccess(token) {
    const dialog = $('#device-choice');
    $('#device-title').textContent = token ? 'Да запомним ли този браузър?' : 'До кого да изпратим линк?';
    $('#device-copy').textContent = token ? 'Избери 30 дни само на лично устройство. Всеки с достъп до този браузър ще може да управлява сайта.' :
      'Ще изпратим еднократен линк до предварително зададения имейл.';
    const first = dialog.querySelector('.primary');
    const second = dialog.querySelector('.dark');
    first.textContent = token ? 'Запомни за 30 дни' : 'Собственик';
    second.textContent = token ? 'Само за 8 часа' : 'Ангел';
    first.onclick = () => dialog.close('first');
    second.onclick = () => dialog.close('second');
    dialog.returnValue = '';
    dialog.onclose = () => {
      dialog.onclose = null;
      if (dialog.returnValue) privateAccess(token, dialog.returnValue === 'first');
    };
    dialog.showModal();
  }
  async function privateAccess(token, first) {
    let title, message;
    try {
      if (demo || location.protocol === 'file:') throw new Error('В демо режим пощата е изключена.');
      if (token) {
        await api('verify', {token, remember:first});
        return location.replace('/admin.html');
      }
      await api('login', {account:first ? 'owner' : 'angel'});
      title = 'Провери пощата си';
      message = 'Отвори последния линк от писмото в този браузър. Линкът важи 10 минути. През това време не изпращаме второ писмо.';
    } catch (error) {
      title = 'Входът не е завършен';
      message = error.status === 401 ? 'Линкът е изтекъл или вече е използван. Поискай нов от логото.' : error.message;
    }
    $('#result-type').textContent = 'Kortsalov Studio';
    $('#result-title').textContent = title;
    $('#result-copy').textContent = message;
    $('#preview').textContent = '';
    setDemoMove(null);
    $('#result').showModal();
  }
  async function checkLink() {
    if (location.hash.startsWith('#entry=')) {
      const token = location.hash.slice(7);
      history.replaceState(null, '', location.pathname + location.search);
      if (/^[a-f0-9]{64}$/.test(token)) chooseAccess(token);
      return;
    }
    if (location.hash === '#booking') {
      history.replaceState(null, '', location.pathname + location.search);

      openDetails();
      return;
    }
    const cancel = location.hash.startsWith('#cancel=');
    if (!cancel && !location.hash.startsWith('#change=')) return;
    const linkToken = location.hash.slice(8);
    history.replaceState(null, '', location.pathname + location.search);
    stopChange();
    try {
      if (!availability) {
        availability = await getAvailability();
        settings = availability.settings;
        demo = availability.demo;
      }
      const info = await api('inspect', { token: linkToken });
      if (cancel) {
        if (!info.cal) throw new Error();
        return confirmCancellation(info, linkToken);
      }
      if (info.cal) availability = { ...availability, ...await cal.load() };
      beginChange({ ...info, token: linkToken });
    } catch (error) { changeError(error); }
  }
  window.addEventListener('hashchange', checkLink);
  refresh().then(checkLink);
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('storage', e => {
    if (demo && [settingsKey, storageKey, studioClient.reviewKey].includes(e.key)) refresh();
  });
})();
