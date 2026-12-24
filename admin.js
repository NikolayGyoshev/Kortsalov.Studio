(() => {
  'use strict';
  const { getAvailability, api } = globalThis.studioClient;
  const schedule = globalThis.StudioSchedule;
  const config = globalThis.STUDIO;
  const $ = sel => document.querySelector(sel);
  const login = $('#login');
  const form = $('#work-form');
  const status = $('#admin-status');
  const dayForm = $('#day-form');
  const dateFormat = new Intl.DateTimeFormat('bg-BG', { month: 'long', timeZone: 'UTC' });
  let calendar, settings, entries = [], selected, moving, paused, dirty = false, saving = false;
  let noticeTimer;
  const notify = (text, error = false) => {
    clearTimeout(noticeTimer);
    status.textContent = text;
    status.classList.toggle('error', error);
    if (text) noticeTimer = setTimeout(() => { status.textContent = ''; }, error ? 8500 : 4500);
  };
  function showLogin(verify = false) {
    $('#dashboard').hidden = $('#logout').hidden = true;
    $('#sign-in').hidden = false;
    $('#code-label').hidden = $('#new-code').hidden = login.elements.code.disabled = !verify;
    login.elements.email.readOnly = verify;
    login.elements.code.value = '';
    login.querySelector('[type=submit]').textContent = verify ? 'Вход' : 'Изпрати код';
    $('#login-hint').textContent = verify
      ? 'Ако адресът е разрешен, ще получиш код. Той важи 10 минути.'
      : 'Вход с еднократен код за администратори.';
    (verify ? login.elements.code : login.elements.email).focus();
  }
  async function run(action, button) {
    if (saving) return;
    saving = true;
    notify('');
    if (button) button.disabled = true;
    try { return await action(); }
    catch (error) {
      if (error.status === 401 && $('#sign-in').hidden) showLogin();
      notify(error.message, true);
    } finally { saving = false; if (button) button.disabled = false; }
  }
  const make = (tag, text, cls = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = cls;
    return el;
  };
  function periodRow(title, value, fallback) {
    const row = make('div', '', 'period-row');
    const label = make('label', title);
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = Boolean(value);
    label.prepend(toggle);
    row.append(label);
    const inputs = ['Начало', 'Край'].map((field, i) => {
      const input = document.createElement('select');
      input.required = true;
      input.setAttribute('aria-label', title + ' · ' + field);
      for (let quarter = i; quarter < 96 + i; quarter++) {
        input.add(new Option(schedule.time(quarter * 15), quarter / 4));
      }
      input.value = (value || fallback || [10, 19])[i];
      if (i) row.append(make('span', '–'));
      row.append(input);
      return input;
    });
    toggle.onchange = () => inputs.forEach(input => { input.disabled = !toggle.checked; });
    toggle.onchange();
    return row;
  }
  function readRow(row) {
    if (!row.querySelector('input').checked) return null;
    return Array.from(row.querySelectorAll('select'), input => Number(input.value));
  }
  const decision = $('#decision');
  decision.oncancel = event => {
    event.preventDefault();
    decision.close('stay');
  };
  function ask(title, description, accept, rows = [], { leave = false, danger = false } = {}) {
    if (decision.open) return Promise.resolve('stay');
    $('#question').textContent = title;
    $('#explanation').textContent = description;
    $('#review').replaceChildren(...rows.flatMap(([label, text]) => [
      make('dt', label), make('dd', text)
    ]));
    $('#discard').hidden = !leave;
    $('#stay').textContent = leave ? 'Остани' : 'Назад';
    $('#accept').textContent = accept;
    $('#accept').classList.toggle('destructive', danger);
    decision.returnValue = 'stay';
    decision.showModal();
    return new Promise(resolve => {
      decision.onclose = () => resolve(decision.returnValue);
    });
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const interval = period => period ? period.map(t => schedule.time(t * 60)).join(' – ') : 'Почивен ден';
  function weekValues() {
    return { hours: Array.from($('#week-hours').children, readRow),
      address: form.elements.address.value.trim(), phone: form.elements.phone.value.trim() };
  }
  function changes() {
    const rows = [];
    if (!form.hidden) {
      const week = weekValues();
      week.hours.forEach((value, i) => {
        if (!same(value, settings.hours[i])) rows.push([schedule.dayNames[i], interval(value)]);
      });
      if (week.address !== settings.address) rows.push(['Адрес', week.address || 'Без адрес']);
      if (week.phone !== settings.phone) rows.push(['Телефон', week.phone || 'Без телефон']);
    } else {
      const period = readRow($('#single-hours'));
      const original = schedule.pausesFor(selected, settings, calendar.demo);
      if (!same(period, schedule.periodFor(selected, settings))) rows.push(['Смяна', interval(period)]);
      if (period) {
        const blocked = paused.filter(t => !original.includes(t)).sort();
        const opened = original.filter(t => !paused.includes(t));
        if (blocked.length) rows.push(['Блокиране', blocked.join(', ')]);
        if (opened.length) rows.push(['Освобождаване', opened.join(', ')]);
      }
    }
    return rows;
  }
  function updateDirty() {
    dirty = changes().length > 0;
    if (dirty) guardBack();
    $('#work-state').textContent = dirty && !form.hidden ? 'Незапазени промени' : '';
    form.querySelector('[type=submit]').disabled = !dirty || form.hidden;
  }
  // Една допълнителна стъпка при редакция позволява избор и с бутона „Назад“.
  let guarded = Boolean(history.state?.akEdit);
  function guardBack() {
    if (guarded || history.length < 2) return;
    history.pushState({ akEdit: true }, '');
    guarded = true;
  }
  window.addEventListener('popstate', async event => {
    const back = guarded && !event.state?.akEdit;
    guarded = Boolean(event.state?.akEdit);
    if (!back) return;
    if (decision.open) {
      decision.close('stay');
      if (dirty) guardBack();
      return;
    }
    if (await canLeave()) history.back();
    else if (dirty) guardBack();
  });
  function contextLabel() {
    return form.hidden ? schedule.dayLabel(selected) : 'Работно време и контакти';
  }
  async function canLeave() {
    if (saving || decision.open) return false;
    notify('');
    if (!dirty) return true;
    const result = await ask('Незапазени промени', contextLabel(), 'Запази и продължи', changes(), { leave: true });
    if (result === 'accept') return run(() => save(currentSettings()));
    if (result !== 'discard') return false;
    dirty = false;
    selectDay(selected);
    drawHours();
    return true;
  }
  for (const link of document.querySelectorAll('.admin-bar a')) {
    link.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      if (await canLeave()) {
        if (guarded) location.replace(link.href);
        else location.assign(link.href);
      }
    });
  }

  // При презареждане браузърът не изчаква диалог. Пазим само редакцията на графика в този раздел.
  const draftKey = 'ak-work-draft';
  window.addEventListener('pagehide', () => {
    if (!dirty || !$('#sign-in').hidden) return;
    const draft = form.hidden ? { date: selected, period: readRow($('#single-hours')), paused } : { week: weekValues() };
    try { sessionStorage.setItem(draftKey, JSON.stringify({ draft, settings, demo: calendar.demo })); } catch {}
  });
  function recoverDraft() {
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(draftKey));
      sessionStorage.removeItem(draftKey);
    } catch { return; }
    if (!saved || saved.demo !== calendar.demo) return;
    const { draft } = saved;
    if (!same(saved.settings, settings) || draft.date < calendar.today) {
      notify('Графикът се е променил. Провери актуалните часове преди нова редакция.', true);
      return;
    }
    if (draft.week) {
      selectPanel('show-hours');
      drawHours(draft.week);
    } else {
      selectDay(draft.date);
      paused = draft.paused;
      $('#single-hours').replaceChildren(periodRow('Работен ден', draft.period, schedule.periodFor(selected, settings)));
      updateDirty();
      renderDay();
    }
    if (dirty) notify('Възстановихме незапазените промени. Прегледай ги преди запис.');
  }

  function selectPanel(id) {
    $('.schedule-source').hidden = id === 'show-reviews';
    for (const button of document.querySelectorAll('.admin-tools button')) {
      const active = button.id === id;
      button.setAttribute('aria-pressed', String(active));
      if (active) $('#page-title').textContent = button.textContent;
      document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
    }
  }
  const slotLabel = slot => schedule.dayLabel(slot.slice(0, 10), false) + ' · ' + slot.slice(11);
  const dayEntries = date => entries.filter(entry => entry.slot.startsWith(date));
  function filterEntries() {
    const normalize = value => value.toLocaleLowerCase('bg').replace(/\s+/g, '');
    const query = normalize($('#find-client').value);
    const matches = entries.filter(({ slot, data }) => {
      const date = slot.slice(0, 10).split('-').reverse().join('.');
      return [data?.name, data?.phone, data?.email, date, slot, slotLabel(slot)]
        .some(value => value && normalize(value).includes(query));
    });
    $('#result-count').textContent = matches.length;
    displayEntries($('#all-entries'), matches);
  }
  $('#find-client').oninput = filterEntries;
  function displayEntries(list, records) {
    list.replaceChildren();
    if (!records.length && list.id === 'all-entries') {
      list.append(make('p', entries.length ? 'Няма съвпадения. Опитай с друго име или дата.' : 'Няма предстоящи резервации.', 'empty-list'));
    }
    for (const { slot, data, delivery, cal } of records) {
      const row = make('article', '', 'entry');
      const date = make('div', '', 'entry-date');
      date.append(make('strong', slot.slice(11)), make('span', schedule.dayLabel(slot.slice(0, 10))));
      const client = make('div', '', 'client-info');
      client.append(make('strong', data?.name || 'Запазен час'));
      if (data) client.append(make('p', [data.phone, data.email, data.message].filter(Boolean).join('\n')));
      row.append(date, client);
      if (!schedule.fits(slot, settings)) row.append(make('p', 'Извън новото работно време', 'error'));
      if (delivery === 'failed') row.append(make('p', 'Разписката не беше изпратена.', 'error'));
      if (cal) {
        row.append(make('span','Cal.com · до ' + data.end,'hint'));
        list.append(row);
        continue;
      }
      const actions = make('div', '', 'entry-actions');
      function action(text, fn) {
        const button = make('button', text);
        button.type = 'button';
        button.onclick = async () => { if (await canLeave()) run(fn, button); };
        actions.append(button);
        return button;
      }
      if (data || calendar.demo) action('Промени часа', async () => {
        await load();
        moving = slot;
        $('#moving-label').textContent = [data?.name, slotLabel(slot)].filter(Boolean).join(' · ');
        selectPanel('show-calendar');
        selectDay(slot.slice(0, 10));
        $('#moving').scrollIntoView({ block: 'center' });
      });
      if (data && !calendar.demo) action('Нова разписка', async () => {
        if (await ask('Нова разписка', 'Предишният линк за промяна ще спре да работи.', 'Изпрати разписка',
          [['Час', slotLabel(slot)], ['До', calendar.testing ? 'Пробния адрес' : data.email]]) !== 'accept') return;
        const result = await api('admin-receipt', { slot });
        await reload();
        notify(result.receipt ? 'Разписката е изпратена.' : 'Грешка при изпращане.', !result.receipt);
      });
      action('Отмени часа', async () => {
        if (await ask('Отмяна на резервация', 'Часът ще бъде освободен за други клиенти.', 'Отмени часа',
          [['Клиент', data?.name || 'Запазен час'], ['Час', slotLabel(slot)]], { danger: true }) !== 'accept') return;
        const result = await api('admin-cancel', { slot });
        await reload();
        notify(result.receipt === false ? 'Часът е освободен, но клиентът не получи имейл.' : 'Часът е освободен.');
      }).className = 'danger';
      row.append(actions);
      list.append(row);
    }
  }

  // Дневната решетка показва и пресичанията с часове, записани преди промяна на графика.
  function timeline(date, period, pauses) {
    const records = dayEntries(date);
    const now = schedule.localNow(new Date());
    const slots = schedule.timesFor(period).map(time => {
      const slot = date + ' ' + time;
      let state = 'free';
      if (records.some(row => row.cal ? time < row.data.end && row.slot.slice(11) < schedule.range(time).slice(-5)
        : schedule.overlaps(row.slot.slice(11), time))) state = 'booked';
      else if (slot <= now) state = 'past';
      else if (config.blockedSlots.some(b => b.startsWith(date) && schedule.overlaps(b.slice(11), time))) state = 'fixed';
      else if (pauses.some(t => schedule.overlaps(t, time))) state = 'paused';
      return { time, state };
    });
    return { slots, booked: records.length, free: slots.filter(s => s.state === 'free').length };
  }
  function renderMonth() {
    const first = selected.slice(0, 7) + '-01';
    const month = dateFormat.format(new Date(first));
    $('#planner-month').textContent = month[0].toUpperCase() + month.slice(1) + ' ' + first.slice(0, 4);
    $('#planner-prev').disabled = first.slice(0, 7) <= calendar.today.slice(0, 7);
    $('#planner-next').disabled = first.slice(0, 7) >= (moving ? calendar.until.slice(0, 7) : '9999-12');
    const grid = $('.month-grid');
    const count = new Date(Date.UTC(+first.slice(0, 4), +first.slice(5, 7), 0)).getUTCDate();
    const offset = schedule.weekday(first);
    const cells = Math.ceil((offset + count) / 7) * 7;
    const buttons = [];
    for (let i = 0; i < cells; i++) {
      const date = schedule.shift(first, i - offset);
      const outside = i < offset || i >= offset + count;
      const button = make('button', '', 'date-cell');
      button.type = 'button';
      button.dataset.date = date;
      button.disabled = date < calendar.today || (moving && date > calendar.until);
      button.classList.toggle('outside', outside);
      button.setAttribute('aria-pressed', String(date === selected));
      if (date === calendar.today) button.setAttribute('aria-current', 'date');
      const line = make('span', '', 'date-line');
      line.append(make('b', Number(date.slice(-2))));
      button.append(line);
      let label = schedule.dayLabel(date);
      if (!button.disabled) {
        const period = schedule.periodFor(date, settings);
        const plan = timeline(date, period, schedule.pausesFor(date, settings, calendar.demo));
        if (Object.hasOwn(settings.special, date) || Object.hasOwn(settings.pauses || {}, date)) {
          line.append(make('span', '', 'custom-date'));
          label += ', променен график';
        }
        if (!period && !plan.booked) {
          button.classList.add('off');
          button.append(make('small', 'Почивка'));
          label += ', почивен ден';
        } else {
          const info = plan.booked ? plan.booked + (plan.booked === 1 ? ' запазен' : ' запазени') :
            plan.free === 1 ? '1 свободен' : plan.free + ' свободни';
          button.append(make('small', info));
          const bars = make('span', '', 'date-bars');
          for (const state of ['booked', 'free', 'paused', 'past']) {
            const total = plan.slots.filter(s => (s.state === 'fixed' ? 'paused' : s.state) === state).length;
            if (!total) continue;
            const part = make('i', '', state);
            part.style.flexGrow = total;
            bars.append(part);
          }
          if (plan.booked && !plan.slots.some(s => s.state === 'booked')) bars.append(make('i', '', 'booked'));
          button.append(bars);
          label += ', свободни ' + plan.free + ', запазени ' + plan.booked;
        }
      }
      button.setAttribute('aria-label', label);
      button.title = label;
      button.onclick = async () => {
        if (date !== selected && await canLeave()) {
          selectDay(date);
          grid.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
        }
        if (date === selected && matchMedia('(max-width: 850px)').matches) {
          $('#day-sheet').scrollIntoView({ block: 'start' });
        }
      };
      buttons.push(button);
    }
    grid.replaceChildren(...buttons);
  }
  function selectDay(date) {
    const changed = selected !== date;
    selected = date;
    $('#moving').hidden = !moving;
    const period = schedule.periodFor(date, settings);
    paused = [...schedule.pausesFor(date, settings, calendar.demo)];
    $('#single-hours').replaceChildren(periodRow('Работен ден', period));
    $('#single-hours').hidden = $('.save-day').hidden = Boolean(moving);
    $('#planner-weekday').textContent = schedule.dayNames[schedule.weekday(date)];
    $('#previous-day').disabled = date <= calendar.today;
    $('#next-day').disabled = date >= (moving ? calendar.until : '9999-12-31');
    $('#planner-date').textContent = schedule.dayLabel(date, false).split(', ')[1];
    $('#day-reset').hidden = !(Object.hasOwn(settings.special, date) || Object.hasOwn(settings.pauses || {}, date));
    renderMonth();
    renderDay();
    if (changed && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      $('#day-sheet').animate([{ opacity: .58, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], {
        duration: 250, easing: 'ease-out'
      });
    }
  }
  function renderDay() {
    const period = readRow($('#single-hours'));
    const { slots, booked, free } = timeline(selected, period, paused);
    const days = $('#day-times');
    days.replaceChildren();
    const valid = !period || slots.length > 0;
    $('#day-save').disabled = !dirty || !valid;
    const hint = $('#day-hint');
    hint.textContent = !period ? 'Почивен ден' : !valid ? 'Остави време за поне едно подстригване.' : '';
    if (valid && period) {
      const blocked = slots.filter(s => ['paused','fixed'].includes(s.state)).length;
      for (const [label, count] of [['Свободни',free], ['Запазени',booked], ['Блокирани',blocked]]) {
        const stat = make('span', label);
        stat.prepend(make('b', count));
        hint.append(stat);
      }
    }
    const states = { free: 'Свободен', paused: 'Блокиран', booked: 'Запазен', fixed: 'Блокиран', past: 'Отминал' };
    for (const { time, state } of slots) {
      const button = make('button', '', 'slot ' + state);
      button.type = 'button';
      button.append(make('b', time), make('small', states[state]));
      button.disabled = moving ? state !== 'free' : !['free','paused'].includes(state);
      if (!moving) button.setAttribute('aria-pressed', String(state === 'paused'));
      button.onclick = async () => {
        if (moving) {
          const next = selected + ' ' + time;
          if (await ask('Преместване на час', 'Провери новата дата и час на посещението.', 'Премести часа',
            [['Предишен час', slotLabel(moving)], ['Нов час', slotLabel(next)]]) !== 'accept') return;
          run(async () => {
            const result = await api('admin-move', { slot: moving, date: selected, start: time });
            moving = null;
            await reload();
            notify(result.receipt === false ? 'Часът е преместен. Неуспешна доставка на разписката.' : 'Часът е преместен.');
          }, button);
        } else {
          paused = state === 'paused' ? paused.filter(t => !schedule.overlaps(t, time)) : [...paused, time];
          updateDirty();
          renderDay();
          days.children[slots.findIndex(s => s.time === time)].focus({ preventScroll: true });
        }
      };
      days.append(button);
    }
    $('#slot-guide').textContent = moving ? 'Избери свободен час, за да преместиш резервацията.' :
      !period ? 'Включи „Работен ден“, за да отвориш часове за тази дата.' :
      'Натисни час, за да го блокираш или освободиш.';
    $('#day-entries').hidden = Boolean(moving);
    displayEntries($('#day-entries'), dayEntries(selected));
  }
  function drawHours(values = settings) {
    $('#all-hours').replaceChildren(periodRow('Всички дни', values.hours.find(Boolean) || null));
    $('#all-feedback').textContent = '';
    $('#week-hours').replaceChildren(...values.hours.map((period, i) => periodRow(schedule.dayNames[i], period, settings.hours[i])));
    form.elements.address.value = values.address;
    form.elements.phone.value = values.phone;
    $('#work-state').textContent = '';
    form.querySelector('[type=submit]').disabled = true;
    if (values !== settings) updateDirty();
  }
  $('#apply-week').onclick = () => {
    const period = readRow($('#all-hours'));
    const feedback = $('#all-feedback');
    const hours = Array(7).fill(period);
    if (schedule.validateSettings({ ...settings, hours })) {
      feedback.textContent = 'Провери началния и крайния час. Остави време за поне едно подстригване.';
      return;
    }
    const days = $('#week-hours');
    const previous = Array.from(days.children, row =>
      Array.from(row.querySelectorAll('select'), input => Number(input.value)));
    days.replaceChildren(...hours.map((value,i) => periodRow(schedule.dayNames[i],value,previous[i])));
    updateDirty();
    feedback.textContent = (period ? interval(period) : 'Почивка') + ' за всички дни, включително събота и неделя.' +
      (dirty ? ' Прегледай графика и запази промените.' : '');
  };
  async function load() {
    calendar = await getAvailability();
    const result = await api('admin-list');
    renderReviews(result.reviews || []);
    settings = result.settings;
    entries = result.entries;
  }
  function renderReviews(reviews) {
    const list = $('#moderation');
    list.replaceChildren();
    if (!reviews.length) list.append(make('p','Все още няма отзиви.','empty-list'));
    for (const {id,author,rating,comment,published} of reviews) {
      const item = make('article','');
      item.append(make('strong',author + ' · ' + rating + '/5'),
        make('span',published ? 'Одобрен' : 'Чака одобрение','hint'),make('p',comment));
      for (const action of published ? ['delete'] : ['publish','delete']) {
        const remove = action === 'delete';
        const button = make('button',remove ? 'Изтрий' : 'Одобри',remove ? 'text-btn danger' : 'btn primary');
        button.type = 'button';
        button.onclick = async () => {
          if (remove && await ask('Изтриване на отзив','Отзивът от ' + author + ' ще бъде изтрит окончателно.', 'Изтрий',[],{danger:true}) !== 'accept') return;
          run(async () => {
            await api('admin-review',{id,action});
            await load();
            notify(remove ? 'Отзивът е изтрит.' : 'Отзивът е одобрен.');
          },button);
        };
        item.append(button);
      }
      list.append(item);
    }
  }
  async function reload() {
    await load();
    if (selected < calendar.today || !selected) selected = calendar.today;
    selectDay(selected);
    filterEntries();
    drawHours();
  }
  async function save(next,forceSync=false) {
    const error = schedule.validateSettings(next);
    if (error) return notify(error, true);
    const result = await api('admin-settings', { settings: next, version: JSON.stringify(settings),forceSync });
    settings = result.settings;
    dirty = false;
    await reload();
    const outside = entries.filter(entry => !schedule.fits(entry.slot, settings)).length;
    notify('Промените са запазени.' + (outside ? ' Резервации извън новия график — ' + outside + '. Виж „Резервации“.' : ''));
    return true;
  }
  function currentSettings(reset = false) {
    if (!form.hidden) return { ...settings, ...weekValues() };
    const next = structuredClone(settings);
    next.pauses ||= {};
    if (reset) {
      delete next.special[selected];
      delete next.pauses[selected];
    } else {
      const period = readRow($('#single-hours'));
      next.special[selected] = period;
      next.pauses[selected] = period ? [...paused].sort() : [];
    }
    return next;
  }
  async function reviewChanges(reset = false) {
    if (saving || decision.open) return;
    const next = currentSettings(reset);
    const error = schedule.validateSettings(next);
    if (error) return notify(error, true);
    const result = reset
      ? await ask('Връщане към седмичния график', 'Специалните настройки и блокираните часове за този ден ще се изчистят.',
        'Върни графика', [[schedule.dayLabel(selected, false), interval(schedule.periodFor(selected, next))]])
      : await ask('Преглед на промените', contextLabel(), 'Запази', changes());
    if (result === 'accept') await run(() => save(next));
  }
  async function moveMonth(step) {
    if (!await canLeave()) return;
    const year = +selected.slice(0, 4), month = +selected.slice(5, 7);
    const first = new Date(Date.UTC(year, month - 1 + step, 1)).toISOString().slice(0, 10);
    selectDay(first < calendar.today ? calendar.today : first);
  }
  $('#planner-prev').onclick = () => moveMonth(-1);
  for (const [id, delta] of [['#previous-day', -1], ['#next-day', 1]]) {
    $(id).onclick = async () => {
      if (await canLeave()) selectDay(schedule.shift(selected, delta));
    };
  }
  $('#planner-next').onclick = () => moveMonth(1);
  $('#today').onclick = async () => { if (selected !== calendar.today && await canLeave()) selectDay(calendar.today); };
  $('#end-move').onclick = () => { moving = null; selectDay(selected); };
  $('#single-hours').onchange = () => { updateDirty(); renderDay(); };
  form.oninput = event => {
    $('#all-feedback').textContent = '';
    if (!event.target.closest('#all-hours')) updateDirty();
  };
  dayForm.onsubmit = form.onsubmit = event => {
    event.preventDefault();
    if (dirty) reviewChanges();
  };
  $('#day-reset').onclick = () => reviewChanges(true);
  $('#sync-hours').hidden = !config.calSync;
  $('#sync-hours').onclick = async () => {
    if (await ask('Изпрати графика към Cal.com', 'Това ще замени седмичното работно време в свързания график и ще приложи изключенията от сайта. Ще се запазят и текущите редакции.', 'Изпрати', changes()) === 'accept')
      await run(() => save(currentSettings(),true));
  };
  for (const button of document.querySelectorAll('.admin-tools button')) {
    button.onclick = async () => {
      if (button.getAttribute('aria-pressed') === 'true' || !await canLeave()) return;
      moving = null;
      run(async () => { await reload(); selectPanel(button.id); });
    };
  }
  async function dashboard() {
    await reload();
    $('#sign-in').hidden = true;
    $('#dashboard').hidden = false;
    $('#logout').hidden = calendar.demo;
    $('#panel-label').textContent = calendar.demo ? 'Управление · Демо' : 'Управление';
    $('#online-bookings').hidden = !config.calEvent;
    $('#mode-note').textContent = config.calSync ? 'Промените в работното време се изпращат към Cal.com при запазване. Онлайн резервациите се обновяват при известие от Cal.com.' :
      config.calEvent ? 'Промените в този график не засягат онлайн часовете в Cal.com.' :
      calendar.testing ? 'Писмата отиват до тестовия адрес.' : 'Часовете са в българско време.';
    selectPanel('show-calendar');
    recoverDraft();
  }
  $('#new-code').onclick = () => { notify(''); showLogin(); };
  login.onsubmit = event => {
    event.preventDefault();
    const verify = !login.elements.code.disabled;
    run(async () => {
      await api(verify ? 'verify' : 'login', Object.fromEntries(new FormData(login)));
      if (verify) await dashboard();
      else showLogin(true);
    }, event.submitter);
  };
  $('#logout').onclick = async () => {
    if (await canLeave()) run(async () => { await api('logout'); location.replace($('#back-home').href); });
  };
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  run(async () => {
    calendar = await getAvailability();
    $('#local-date').textContent = schedule.dayLabel(calendar.today);
    if (calendar.demo || (await api('session')).active) await dashboard();
    else showLogin();
  });
})();
