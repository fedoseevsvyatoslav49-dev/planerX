const MONTHS_NOMINATIVE = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

const elements = {
  boot: document.getElementById('boot-screen'),
  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  password: document.getElementById('password'),
  loginError: document.getElementById('login-error'),
  loginButton: document.getElementById('login-button'),
  appView: document.getElementById('app-view'),
  logoutButton: document.getElementById('logout-button'),
  calendarHeading: document.getElementById('calendar-heading'),
  calendarGrid: document.getElementById('calendar-grid'),
  prevMonth: document.getElementById('prev-month'),
  nextMonth: document.getElementById('next-month'),
  todayButton: document.getElementById('today-button'),
  newBookingButton: document.getElementById('new-booking-button'),
  bookingsCount: document.getElementById('bookings-count'),
  bookingsList: document.getElementById('bookings-list'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modal: document.getElementById('booking-modal'),
  modalClose: document.getElementById('modal-close'),
  modalEyebrow: document.getElementById('modal-eyebrow'),
  modalTitle: document.getElementById('modal-title'),
  bookingForm: document.getElementById('booking-form'),
  clientName: document.getElementById('client-name'),
  startDate: document.getElementById('start-date'),
  endDate: document.getElementById('end-date'),
  campus: document.getElementById('campus'),
  room: document.getElementById('room'),
  note: document.getElementById('note'),
  quoteTotal: document.getElementById('quote-total'),
  quoteBreakdown: document.getElementById('quote-breakdown'),
  quoteStatus: document.getElementById('quote-status'),
  bookingError: document.getElementById('booking-error'),
  cancelBooking: document.getElementById('cancel-booking'),
  saveBooking: document.getElementById('save-booking'),
  toast: document.getElementById('toast'),
};

const state = {
  bookings: [],
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  editingId: null,
  quote: null,
  quoteError: '',
  quoteRequestId: 0,
  quoteTimer: null,
  saving: false,
  toastTimer: null,
  appVisible: false,
  modalTrigger: null,
};

let loadSequence = 0;

class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function parseISOParts(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function formatMoney(amount) {
  const value = Number(amount);
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return `${String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')} ₽`;
}

function pluralRu(count, one, few, many) {
  const value = Math.abs(count) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function formatDate(value) {
  const parts = parseISOParts(value);
  if (!parts) return value;
  return `${parts.day} ${MONTHS_GENITIVE[parts.month - 1]} ${parts.year}`;
}

function formatDateRange(startValue, endValue) {
  const start = parseISOParts(startValue);
  const end = parseISOParts(endValue);
  if (!start || !end) return `${startValue} — ${endValue}`;
  if (startValue === endValue) return formatDate(startValue);
  if (start.year === end.year && start.month === end.month) {
    return `${start.day}–${end.day} ${MONTHS_GENITIVE[start.month - 1]} ${start.year}`;
  }
  if (start.year === end.year) {
    return `${start.day} ${MONTHS_GENITIVE[start.month - 1]} – ${end.day} ${MONTHS_GENITIVE[end.month - 1]} ${start.year}`;
  }
  return `${formatDate(startValue)} – ${formatDate(endValue)}`;
}

function inclusiveDays(startValue, endValue) {
  const start = parseISOParts(startValue);
  const end = parseISOParts(endValue);
  if (!start || !end) return 0;
  const startTime = Date.UTC(start.year, start.month - 1, start.day);
  const endTime = Date.UTC(end.year, end.month - 1, end.day);
  return Math.floor((endTime - startTime) / 86400000) + 1;
}

function formatDuration(days) {
  return `${days} ${pluralRu(days, 'день', 'дня', 'дней')}`;
}

function toneClass(id) {
  const value = Number(id);
  const index = Number.isFinite(value) ? Math.abs(value) % 6 : 0;
  return `tone-${index}`;
}

function bookingStatus(booking) {
  const today = todayISO();
  if (booking.end_date < today) return 'past';
  if (booking.start_date > today) return 'future';
  return 'current';
}

function statusLabel(status) {
  if (status === 'past') return 'Завершено';
  if (status === 'current') return 'Идёт';
  return 'Скоро';
}

function formatErrorMessage(error) {
  if (error && typeof error.message === 'string' && error.message.length > 0) {
    return error.message;
  }
  return 'Что-то пошло не так. Попробуйте ещё раз.';
}

async function request(path, options = {}) {
  const init = {
    method: options.method || 'GET',
    headers: { ...(options.headers || {}) },
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
    init.headers['Content-Type'] = 'application/json';
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('Нет связи с сервером. Проверьте интернет.');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (response.status === 401 && path !== '/api/login') {
    handleUnauthorized();
  }
  if (!response.ok) {
    const message = data && typeof data.error === 'string'
      ? data.error
      : 'Не удалось выполнить запрос.';
    throw new ApiError(message, response.status, data);
  }
  return data;
}

function showLogin(message = '') {
  closeModal();
  loadSequence += 1;
  state.appVisible = false;
  state.bookings = [];
  elements.appView.hidden = true;
  elements.loginView.hidden = false;
  elements.boot.hidden = true;
  elements.loginForm.reset();
  setLoginError(message);
}

function handleUnauthorized() {
  showLogin('Сессия истекла. Войдите снова.');
}

function setLoginError(message) {
  elements.loginError.textContent = message;
  elements.loginError.hidden = message.length === 0;
}

function setLoginBusy(busy) {
  elements.password.disabled = busy;
  elements.loginButton.disabled = busy;
  elements.loginButton.textContent = busy ? 'Вход…' : 'Войти';
}

function showToast(message, type = '') {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.className = type ? `toast is-${type}` : 'toast';
  elements.toast.hidden = false;
  const timeout = type === 'error' ? 5200 : 3200;
  state.toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, timeout);
}

async function handleLogin(event) {
  event.preventDefault();
  const password = elements.password.value;
  if (password.length === 0) {
    setLoginError('Введите пароль.');
    return;
  }
  setLoginError('');
  setLoginBusy(true);
  try {
    await request('/api/login', {
      method: 'POST',
      body: { password },
    });
    elements.loginForm.reset();
    await openApp();
    showToast('Вход выполнен.', 'success');
  } catch (error) {
    setLoginError(formatErrorMessage(error));
  } finally {
    setLoginBusy(false);
  }
}

async function handleLogout() {
  elements.logoutButton.disabled = true;
  try {
    await request('/api/logout', { method: 'POST' });
    showLogin('Вы вышли из приложения.');
    showToast('Сессия завершена.', 'success');
  } catch (error) {
    if (error.status !== 401) showToast(formatErrorMessage(error), 'error');
  } finally {
    elements.logoutButton.disabled = false;
  }
}

async function openApp() {
  const now = new Date();
  state.viewYear = now.getFullYear();
  state.viewMonth = now.getMonth();
  state.appVisible = true;
  elements.loginView.hidden = true;
  elements.appView.hidden = false;
  elements.boot.hidden = true;
  setLoginError('');
  renderCalendar();
  renderBookingsLoading();
  await loadBookings();
}

function shiftMonth(delta) {
  const date = new Date(Date.UTC(state.viewYear, state.viewMonth + delta, 1));
  state.viewYear = date.getUTCFullYear();
  state.viewMonth = date.getUTCMonth();
  renderCalendar();
}

function goToToday() {
  const now = new Date();
  state.viewYear = now.getFullYear();
  state.viewMonth = now.getMonth();
  renderCalendar();
}

function renderCalendar() {
  const year = state.viewYear;
  const month = state.viewMonth;
  elements.calendarHeading.textContent = `${MONTHS_NOMINATIVE[month]} ${year}`;

  const firstDay = new Date(Date.UTC(year, month, 1));
  const offset = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const today = todayISO();
  const cells = [];

  for (let index = 0; index < offset; index += 1) {
    const blank = document.createElement('div');
    blank.className = 'day-blank';
    blank.setAttribute('aria-hidden', 'true');
    cells.push(blank);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${year}-${pad2(month + 1)}-${pad2(day)}`;
    const booking = state.bookings.find(
      (item) => item.start_date <= iso && item.end_date >= iso,
    );
    cells.push(createDayCell(iso, day, booking, today));
  }

  while (cells.length % 7 !== 0) {
    const blank = document.createElement('div');
    blank.className = 'day-blank';
    blank.setAttribute('aria-hidden', 'true');
    cells.push(blank);
  }

  elements.calendarGrid.replaceChildren(...cells);
}

function createDayCell(iso, day, booking, today) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'day-cell';
  button.dataset.date = iso;
  if (iso === today) button.classList.add('is-today');

  const number = document.createElement('span');
  number.className = 'day-number';
  number.textContent = String(day);
  button.append(number);

  const labelParts = [formatDate(iso)];

  if (booking) {
    button.classList.add('is-booked', toneClass(booking.id));
    const wrapper = document.createElement('span');
    wrapper.className = 'day-booking';

    const client = document.createElement('span');
    client.className = 'day-client';
    client.textContent = booking.name;
    wrapper.append(client);

    const price = document.createElement('span');
    price.className = 'day-price';
    price.textContent = formatMoney(booking.price);
    wrapper.append(price);

    if (booking.campus || booking.room) {
      const badge = document.createElement('span');
      badge.className = 'day-badge';
      const parts = [];
      if (booking.campus) parts.push(`Корпус ${booking.campus}`);
      if (booking.room) parts.push(`Комната ${booking.room}`);
      badge.textContent = parts.join(' · ');
      wrapper.append(badge);
    }

    button.append(wrapper);
    labelParts.push(`Бронирование: ${booking.name}`);
    labelParts.push(`Стоимость ${formatMoney(booking.price)}`);
    if (booking.campus) labelParts.push(`Корпус ${booking.campus}`);
    if (booking.room) labelParts.push(`Комната ${booking.room}`);
  } else {
    labelParts.push('Свободно');
  }

  button.setAttribute('aria-label', `${labelParts.join('. ')}.`);
  button.addEventListener('click', () => openBookingModal(iso));
  return button;
}

function renderBookingsLoading() {
  elements.bookingsCount.textContent = '';
  const message = document.createElement('div');
  message.className = 'list-message';
  message.textContent = 'Загрузка бронирований…';
  elements.bookingsList.replaceChildren(message);
}

function renderBookingsError() {
  elements.bookingsCount.textContent = '';
  const box = document.createElement('div');
  box.className = 'empty-state';

  const title = document.createElement('strong');
  title.textContent = 'Не удалось загрузить бронирования';

  const text = document.createElement('p');
  text.textContent = 'Проверьте соединение и попробуйте снова.';

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'button button-ghost';
  retry.textContent = 'Повторить';
  retry.addEventListener('click', () => loadBookings({ showLoading: true }));

  box.append(title, text, retry);
  elements.bookingsList.replaceChildren(box);
}

function renderBookings() {
  const count = state.bookings.length;
  elements.bookingsCount.textContent = `${count} ${pluralRu(count, 'бронь', 'брони', 'броней')}`;
  elements.bookingsList.replaceChildren();

  if (count === 0) {
    elements.bookingsList.append(createEmptyState());
    return;
  }

  const cards = state.bookings.map(createBookingCard);
  elements.bookingsList.replaceChildren(...cards);
}

function createEmptyState() {
  const box = document.createElement('div');
  box.className = 'empty-state';

  const title = document.createElement('strong');
  title.textContent = 'Пока пусто';

  const text = document.createElement('p');
  text.textContent = 'Нажмите на день в календаре или создайте бронь кнопкой ниже.';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button button-primary';
  button.textContent = 'Создать бронь';
  button.addEventListener('click', () => openBookingModal(todayISO()));

  box.append(title, text, button);
  return box;
}

function createBookingCard(booking) {
  const card = document.createElement('article');
  card.className = `booking-card ${toneClass(booking.id)}`;

  const row = document.createElement('div');
  row.className = 'booking-row';

  const name = document.createElement('h3');
  name.className = 'booking-name';
  name.textContent = booking.name;

  const status = document.createElement('span');
  const statusKey = bookingStatus(booking);
  status.className = `status-badge status-${statusKey}`;
  status.textContent = statusLabel(statusKey);

  row.append(name, status);

  const dates = document.createElement('p');
  dates.className = 'booking-dates';
  const days = inclusiveDays(booking.start_date, booking.end_date);
  dates.textContent = `${formatDateRange(booking.start_date, booking.end_date)} · ${formatDuration(days)}`;

  card.append(row, dates);

  if (booking.campus || booking.room) {
    const details = document.createElement('div');
    details.className = 'booking-details';
    if (booking.campus) {
      const badge = document.createElement('span');
      badge.className = 'booking-badge';
      badge.textContent = `Корпус ${booking.campus}`;
      details.append(badge);
    }
    if (booking.room) {
      const badge = document.createElement('span');
      badge.className = 'booking-badge';
      badge.textContent = `Комната ${booking.room}`;
      details.append(badge);
    }
    card.append(details);
  }

  if (booking.note) {
    const note = document.createElement('p');
    note.className = 'booking-note';
    note.textContent = booking.note;
    card.append(note);
  }

  const footer = document.createElement('div');
  footer.className = 'booking-footer';

  const price = document.createElement('span');
  price.className = 'booking-price';
  price.textContent = formatMoney(booking.price);

  const actions = document.createElement('div');
  actions.className = 'booking-actions';

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'button button-ghost button-small';
  edit.textContent = 'Изменить';
  edit.addEventListener('click', () => openBookingModal(null, booking));

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button button-danger button-small';
  remove.textContent = 'Удалить';
  remove.addEventListener('click', () => removeBooking(booking, remove));

  actions.append(edit, remove);
  footer.append(price, actions);
  card.append(footer);
  return card;
}

async function removeBooking(booking, button) {
  const confirmed = window.confirm(
    `Удалить бронирование «${booking.name}» (${formatDateRange(booking.start_date, booking.end_date)})?`,
  );
  if (!confirmed) return;

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Удаление…';
  try {
    await request(`/api/bookings/${booking.id}`, { method: 'DELETE' });
    showToast('Бронирование удалено.', 'success');
    await loadBookings();
  } catch (error) {
    if (error.status !== 401) showToast(formatErrorMessage(error), 'error');
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function loadBookings(options = {}) {
  const sequence = ++loadSequence;
  if (options.showLoading) renderBookingsLoading();
  try {
    const data = await request('/api/bookings');
    if (sequence !== loadSequence) return;
    state.bookings = Array.isArray(data.bookings) ? data.bookings : [];
    renderCalendar();
    renderBookings();
  } catch (error) {
    if (sequence !== loadSequence) return;
    if (error.status === 401) return;
    if (state.bookings.length === 0) renderBookingsError();
    showToast(formatErrorMessage(error), 'error');
  }
}

function focusSavedDate(dateISO) {
  if (!state.appVisible) return;
  const cell = elements.calendarGrid.querySelector(`[data-date="${dateISO}"]`);
  const target = cell || elements.newBookingButton;
  if (target) target.focus();
}

function isModalOpen() {
  return !elements.modalBackdrop.hidden;
}

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getModalFocusable() {
  return [...elements.modal.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
    (element) => !element.hasAttribute('hidden') && element.getClientRects().length > 0,
  );
}

function setBackgroundInert(inert) {
  for (const region of [elements.appView, elements.loginView]) {
    if (!region) continue;
    region.inert = inert;
    if (inert) {
      region.setAttribute('aria-hidden', 'true');
    } else {
      region.removeAttribute('aria-hidden');
    }
  }
}

function trapModalFocus(event) {
  const focusable = getModalFocusable();
  if (focusable.length === 0) {
    event.preventDefault();
    elements.modal.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  const inside = elements.modal.contains(active);
  if (event.shiftKey && (!inside || active === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (!inside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

function restoreModalFocus() {
  const trigger = state.modalTrigger;
  state.modalTrigger = null;
  if (trigger && trigger.isConnected && !trigger.closest('[hidden]')) {
    trigger.focus();
  }
}

function openBookingModal(dateISO = null, booking = null) {
  const fallbackDate = dateISO || todayISO();
  if (!isModalOpen()) {
    state.modalTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBackgroundInert(true);
  }
  state.editingId = booking ? booking.id : null;
  state.quote = null;
  state.quoteError = '';
  state.saving = false;
  elements.modalEyebrow.textContent = booking ? 'Редактирование' : 'Новая запись';
  elements.modalTitle.textContent = booking ? 'Изменить бронь' : 'Новое бронирование';
  elements.clientName.value = booking ? booking.name : '';
  elements.startDate.value = booking ? booking.start_date : fallbackDate;
  elements.endDate.value = booking ? booking.end_date : fallbackDate;
  elements.campus.value = booking && booking.campus ? booking.campus : '';
  elements.room.value = booking && booking.room ? booking.room : '';
  elements.note.value = booking && booking.note ? booking.note : '';
  hideBookingError();
  elements.saveBooking.textContent = 'Сохранить';
  elements.saveBooking.disabled = true;
  elements.modalBackdrop.hidden = false;
  document.body.classList.add('modal-open');
  resetQuoteUi('Считаем стоимость…');
  scheduleQuote(0);
  window.setTimeout(() => {
    if (isModalOpen()) elements.clientName.focus();
  }, 40);
}

function requestCloseModal() {
  if (state.saving) return;
  closeModal();
}

function closeModal() {
  window.clearTimeout(state.quoteTimer);
  state.quoteTimer = null;
  state.quoteRequestId += 1;
  state.editingId = null;
  state.quote = null;
  state.quoteError = '';
  state.saving = false;
  elements.modalBackdrop.hidden = true;
  elements.bookingForm.reset();
  elements.quoteBreakdown.replaceChildren();
  elements.quoteTotal.textContent = '—';
  resetQuoteUi('Выберите даты, чтобы рассчитать стоимость.');
  hideBookingError();
  elements.saveBooking.textContent = 'Сохранить';
  elements.saveBooking.disabled = true;
  document.body.classList.remove('modal-open');
  setBackgroundInert(false);
  restoreModalFocus();
}

function resetQuoteUi(message) {
  elements.quoteTotal.textContent = '—';
  elements.quoteBreakdown.replaceChildren();
  elements.quoteStatus.textContent = message;
  elements.quoteStatus.classList.remove('is-error');
  state.quote = null;
  state.quoteError = '';
  updateSaveState();
}

function setQuoteError(message) {
  elements.quoteTotal.textContent = '—';
  elements.quoteBreakdown.replaceChildren();
  elements.quoteStatus.textContent = message;
  elements.quoteStatus.classList.add('is-error');
  state.quote = null;
  state.quoteError = message;
  updateSaveState();
}

function scheduleQuote(delay = 320) {
  if (!isModalOpen()) return;
  window.clearTimeout(state.quoteTimer);
  state.quoteTimer = null;
  const sequence = ++state.quoteRequestId;
  state.quote = null;
  state.quoteError = '';
  updateSaveState();

  const start = elements.startDate.value;
  const end = elements.endDate.value;
  if (!start || !end) {
    elements.quoteTotal.textContent = '—';
    elements.quoteBreakdown.replaceChildren();
    elements.quoteStatus.textContent = 'Выберите даты, чтобы рассчитать стоимость.';
    elements.quoteStatus.classList.remove('is-error');
    return;
  }
  if (end < start) {
    setQuoteError('Дата окончания не может быть раньше даты начала.');
    return;
  }

  elements.quoteTotal.textContent = '—';
  elements.quoteBreakdown.replaceChildren();
  elements.quoteStatus.textContent = 'Считаем стоимость…';
  elements.quoteStatus.classList.remove('is-error');

  state.quoteTimer = window.setTimeout(() => {
    requestQuote(start, end, sequence);
  }, delay);
}

async function requestQuote(start, end, sequence) {
  try {
    const data = await request('/api/quote', {
      method: 'POST',
      body: { start_date: start, end_date: end },
    });
    if (sequence !== state.quoteRequestId) return;
    if (elements.startDate.value !== start || elements.endDate.value !== end) return;
    state.quote = data;
    state.quoteError = '';
    renderQuote(data, start, end);
  } catch (error) {
    if (sequence !== state.quoteRequestId) return;
    if (error.status === 401) return;
    setQuoteError(formatErrorMessage(error));
  }
}

function renderQuote(data, start, end) {
  const total = Number(data.total);
  elements.quoteTotal.textContent = formatMoney(total);
  const items = Array.isArray(data.breakdown) ? data.breakdown : [];
  const nodes = items.map((item) => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = item.label;
    const amount = document.createElement('strong');
    amount.textContent = formatMoney(item.amount);
    row.append(label, amount);
    return row;
  });
  elements.quoteBreakdown.replaceChildren(...nodes);
  elements.quoteStatus.textContent = `Расчёт на ${formatDuration(inclusiveDays(start, end))}.`;
  elements.quoteStatus.classList.remove('is-error');
  updateSaveState();
}

function updateSaveState() {
  elements.saveBooking.disabled = state.saving || !state.quote || Boolean(state.quoteError);
  elements.saveBooking.textContent = state.saving ? 'Сохранение…' : 'Сохранить';
}

function setBookingError(message) {
  elements.bookingError.textContent = message;
  elements.bookingError.hidden = false;
}

function hideBookingError() {
  elements.bookingError.textContent = '';
  elements.bookingError.hidden = true;
}

function validateBookingLocally() {
  const name = elements.clientName.value.trim();
  if (name.length === 0) return 'Введите имя клиента.';
  if (name.length > 100) return 'Имя клиента не должно превышать 100 символов.';
  const start = elements.startDate.value;
  const end = elements.endDate.value;
  if (!start) return 'Укажите дату начала.';
  if (!end) return 'Укажите дату окончания.';
  if (end < start) return 'Дата окончания не может быть раньше даты начала.';
  if (inclusiveDays(start, end) > 60) {
    return 'Максимальная длительность бронирования — 60 дней.';
  }
  if (!state.quote || state.quoteError) {
    return state.quoteError || 'Дождитесь расчёта стоимости.';
  }
  return '';
}

async function handleBookingSubmit(event) {
  event.preventDefault();
  if (state.saving) return;

  const validationMessage = validateBookingLocally();
  if (validationMessage) {
    setBookingError(validationMessage);
    return;
  }
  hideBookingError();

  state.saving = true;
  updateSaveState();
  const editingId = state.editingId;
  const payload = {
    name: elements.clientName.value.trim(),
    start_date: elements.startDate.value,
    end_date: elements.endDate.value,
    campus: elements.campus.value.trim(),
    room: elements.room.value.trim(),
    note: elements.note.value.trim(),
  };

  try {
    await request(editingId ? `/api/bookings/${editingId}` : '/api/bookings', {
      method: editingId ? 'PUT' : 'POST',
      body: payload,
    });
    closeModal();
    showToast(editingId ? 'Бронирование обновлено.' : 'Бронирование создано.', 'success');
    await loadBookings();
    focusSavedDate(payload.start_date);
  } catch (error) {
    if (error.status !== 401) setBookingError(formatErrorMessage(error));
  } finally {
    state.saving = false;
    if (isModalOpen()) updateSaveState();
  }
}

function bindEvents() {
  elements.loginForm.addEventListener('submit', handleLogin);
  elements.logoutButton.addEventListener('click', handleLogout);
  elements.prevMonth.addEventListener('click', () => shiftMonth(-1));
  elements.nextMonth.addEventListener('click', () => shiftMonth(1));
  elements.todayButton.addEventListener('click', goToToday);
  elements.newBookingButton.addEventListener('click', () => openBookingModal(todayISO()));
  elements.modalClose.addEventListener('click', requestCloseModal);
  elements.cancelBooking.addEventListener('click', requestCloseModal);
  elements.modalBackdrop.addEventListener('click', (event) => {
    if (event.target === elements.modalBackdrop) requestCloseModal();
  });
  document.addEventListener('keydown', (event) => {
    if (!isModalOpen()) return;
    if (event.key === 'Escape') {
      requestCloseModal();
    } else if (event.key === 'Tab') {
      trapModalFocus(event);
    }
  });
  elements.bookingForm.addEventListener('submit', handleBookingSubmit);
  elements.startDate.addEventListener('input', () => scheduleQuote());
  elements.endDate.addEventListener('input', () => scheduleQuote());
  elements.startDate.addEventListener('change', () => scheduleQuote());
  elements.endDate.addEventListener('change', () => scheduleQuote());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.appVisible && !isModalOpen()) {
      loadBookings();
    }
  });
}

async function init() {
  bindEvents();
  try {
    const response = await fetch('/api/session');
    if (!response.ok) throw new Error('Session request failed.');
    const data = await response.json();
    if (data.authenticated) {
      await openApp();
    } else {
      showLogin();
    }
  } catch {
    showLogin('Не удалось связаться с сервером. Обновите страницу.');
  } finally {
    elements.boot.hidden = true;
  }
}

init();
