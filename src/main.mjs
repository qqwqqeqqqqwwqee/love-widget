import { backendSettings } from './firebase-config.mjs';
import { configureEditor, remoteUpdate, resetEditor, showEditor, unsavedEditorChanges } from './editor.mjs?v=shared-1';
import { momentChanged, refreshTimeline, startTimeline } from './timeline.mjs';
import { readShare } from './share.mjs';
import { claimBrowserDraft, inviteHref, loginName, privateWidget, readBrowserDraft, readInviteCode } from './sync.mjs?v=shared-1';
import { renderWidget, updateClock } from './view.mjs';
import { createWidget } from './widget.mjs';

const byId = id => document.getElementById(id);
const inviteDialog = byId('invite-dialog');
const password = byId('auth-password');
const authLogin = byId('auth-login');
const confirmPassword = byId('confirm-password');
const toggle = byId('toggle-password');
const accountNotice = byId('account-notice');
const inviteStatus = byId('invite-status');
const inviteButton = byId('invite-button');
const shareUrl = byId('share-url');
let cloud;
let user;
let pairId;
let pair;
let saved;
let preview;
let registration = false;
let generation = 0;
let subscriptions = [];
let timer = 0;
let legacy;

function message(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

function explain(error) {
  switch (error.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found': return 'Проверь логин и пароль.';
    case 'auth/email-already-in-use': return 'Этот логин занят. Попробуй другой или войди в свой аккаунт.';
    case 'auth/weak-password': return 'Выбери более длинный пароль.';
    case 'auth/invalid-email': return 'Проверь логин.';
    case 'auth/too-many-requests': return 'Слишком много попыток. Попробуй чуть позже.';
    case 'permission-denied':
    case 'unauthenticated': return 'У этого аккаунта нет доступа.';
    case 'unavailable':
    case 'auth/network-request-failed': return 'Нет связи с сервером. Попробуй ещё раз.';
    default: return error.code ? 'Не удалось выполнить действие. Попробуй ещё раз.' : error.message;
  }
}

async function action(button, execute, failed = error => message(accountNotice, explain(error))) {
  if (button.disabled) return;
  button.disabled = true;
  try { await execute(); } catch (error) { failed(error); }
  finally { button.disabled = false; }
}

function screen(mode, title, description = '') {
  byId('account-panel').hidden = false;
  byId('app-shell').hidden = true;
  byId('account-title').textContent = title;
  message(byId('account-description'), description);
  message(accountNotice, '');
  byId('auth-form').hidden = mode !== 'auth';
  byId('create-actions').hidden = mode !== 'create';
  byId('join-actions').hidden = mode !== 'join';
  byId('switch-account').hidden = !user || mode === 'loading';
  byId('retry-account').hidden = mode !== 'error';
}

function authScreen() {
  const invitation = readInviteCode(new URL(location.href));
  screen('auth', registration ? 'Регистрация' : 'Вход', invitation ? 'Используй логин, на который тебя пригласили.' : '');
  byId('auth-submit').textContent = registration ? 'Зарегистрироваться' : 'Войти';
  byId('auth-switch').textContent = registration ? 'Уже есть аккаунт' : 'Создать аккаунт';
  byId('login-hint').hidden = byId('password-hint').hidden = byId('confirm-field').hidden = !registration;
  confirmPassword.disabled = !registration;
  confirmPassword.value = '';
  setPasswordVisible(false);
  password.autocomplete = registration ? 'new-password' : 'current-password';
  password.minLength = registration ? 10 : 1;
}

function setPasswordVisible(visible) {
  password.type = confirmPassword.type = visible ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(visible));
  toggle.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
}

toggle.addEventListener('click', () => setPasswordVisible(password.type === 'password'));

function findLegacy() {
  if (location.hash.startsWith('#v1.')) {
    return { widget: privateWidget(readShare(location.hash)) };
  }
  try { return readBrowserDraft(window.localStorage, user.uid); } catch { return null; }
}

function createScreen(notice = '') {
  try { legacy = findLegacy(); }
  catch { legacy = null; notice = 'Старая ссылка повреждена. Открой её целиком или зайди на сайт по обычному адресу.'; }
  screen('create', 'Твой виджет');
  byId('import-legacy').hidden = !legacy;
  message(accountNotice, notice);
}

function clearLink() {
  const url = new URL(location.href);
  url.searchParams.delete('i');
  url.hash = '';
  history.replaceState(history.state, '', url);
}

function tick() {
  clearTimeout(timer);
  const widget = preview ?? saved?.widget;
  if (!widget || widget.start === null || byId('app-shell').hidden) return;
  const now = Date.now();
  updateClock(widget, now);
  if (saved?.revision) refreshTimeline(saved.widget);
  if (!document.hidden) {
    const step = widget.clock === 'seconds' ? 1000 : 60_000;
    const delay = step - Math.max(0, now - widget.start) % step;
    timer = setTimeout(tick, Math.max(20, delay));
  }
}

function updateInviteLink(code) {
  byId('invite-link').hidden = !code;
  shareUrl.value = code ? inviteHref(location.href, code) : '';
  byId('make-invite').textContent = code ? 'Заменить ссылку' : 'Создать ссылку';
}

function resetSession() {
  ++generation;
  for (const stop of subscriptions) stop();
  subscriptions = [];
  pairId = pair = saved = preview = legacy = null;
  clearTimeout(timer);
  if (inviteDialog.open) inviteDialog.close();
  byId('invite-login').value = '';
  updateInviteLink(null);
  message(byId('widget-notice'), '');
  byId('invite-warning').hidden = true;
  resetEditor();
  renderWidget(createWidget());
}

function renderReady() {
  if (!pair || !saved) return;
  byId('account-panel').hidden = true;
  byId('app-shell').hidden = false;
  const owner = user.uid === pair.owner;
  byId('settings-button').hidden = false;
  inviteButton.hidden = !owner || pair.partner !== null || saved.widget.start === null;
  if (inviteButton.hidden && inviteDialog.open) inviteDialog.close();
  byId('connection-label').textContent = pair.partner ? 'Общий виджет' : saved.revision ? 'Партнёр ещё не подключён' : 'Черновик';
  renderWidget(preview ?? saved.widget);
  tick();
}

function watchPair(member, session) {
  let watchingTimeline = false;
  pairId = member.pairId;
  function failed(error) {
    if (session !== generation) return;
    if (!byId('app-shell').hidden && !['permission-denied', 'unauthenticated'].includes(error.code)) {
      message(byId('widget-notice'), 'Обновление прервано. Проверь соединение и открой сайт ещё раз.');
      return;
    }
    resetSession();
    screen('error', 'Виджет недоступен', explain(error));
  }
  function received() {
    renderReady();
    if (pair && saved && !watchingTimeline) {
      watchingTimeline = true;
      subscriptions.push(startTimeline(cloud, pairId, user.uid, saved.widget, explain));
    }
  }
  subscriptions = [
    cloud.watchPair(pairId, data => {
      if (session !== generation) return;
      pair = data;
      if (inviteDialog.open) updateInviteLink(data.invite);
      received();
    }, failed),
    cloud.watchWidget(pairId, data => {
      if (session !== generation || (saved && data.revision < saved.revision)) return;
      saved = data;
      remoteUpdate(data);
      received();
    }, failed),
  ];
}

async function enterSession(account) {
  resetSession();
  const session = generation;
  user = account;
  if (!user) {
    registration = false;
    password.value = confirmPassword.value = '';
    return authScreen();
  }
  password.value = confirmPassword.value = '';
  registration = false;
  setPasswordVisible(false);
  const login = loginName(user.email);
  if (!login && !user.emailVerified) {
    return screen('setup', 'Старая регистрация не завершена', 'Выйди и создай аккаунт с логином.');
  }
  screen('loading', 'Загрузка виджета…');
  try {
    const member = await cloud.getMember(user.uid);
    if (session !== generation) return;
    if (member) {
      if (new URL(location.href).searchParams.has('i')) {
        byId('invite-warning').hidden = false;
      }
      watchPair(member, session);
      return;
    }
    const url = new URL(location.href);
    const code = readInviteCode(url);
    if (!code) {
      return createScreen(url.searchParams.has('i') ? 'Ссылка-приглашение неполная.' : '');
    }
    const invitation = await cloud.getInvite(code);
    if (session !== generation) return;
    if (invitation) screen('join', 'Вступить в виджет?', login ? `Приглашение для ${login}.` : 'Приглашение для этого аккаунта.');
    else createScreen('Приглашение больше не действует.');
  } catch (error) {
    if (session !== generation) return;
    if (error.code === 'permission-denied' && readInviteCode(new URL(location.href))) {
      createScreen('Приглашение больше не действует или рассчитано на другой логин.');
    } else {
      screen('error', 'Не удалось открыть виджет', explain(error));
    }
  }
}

configureEditor({
  preview(widget) {
    preview = widget;
    if (!widget && saved?.revision === 0) {
      saved = pair = null;
      renderWidget(createWidget());
      createScreen();
    } else renderReady();
  },
  async save(widget, base) {
    const session = generation;
    try {
      if (base.revision === 0) {
        await cloud.createPair(user.uid, widget);
        if (session === generation) {
          clearLink();
          await enterSession(user);
        }
        return;
      }
      const result = await cloud.saveWidget(pairId, widget, base);
      if (session === generation && !result.conflicts && saved.revision <= result.revision) {
        saved = result;
        renderReady();
      }
      return result;
    } catch (error) { throw new Error(explain(error)); }
  },
});

const authSubmit = byId('auth-submit');
byId('auth-form').addEventListener('submit', event => {
  event.preventDefault();
  message(accountNotice, '');
  action(authSubmit, async () => {
    if (!authLogin.value.trim()) { authLogin.focus(); throw new Error('Введи логин.'); }
    if (!password.value) { password.focus(); throw new Error('Введи пароль.'); }
    if (registration && password.value.length < 10) { password.focus(); throw new Error('В пароле должно быть хотя бы 10 символов.'); }
    if (registration && confirmPassword.value !== password.value) {
      confirmPassword.focus();
      throw new Error('Пароли не совпадают. Проверь повторный ввод.');
    }
    byId('auth-switch').disabled = true;
    authSubmit.textContent = registration ? 'Создаём аккаунт…' : 'Входим…';
    try {
      if (registration) await cloud.register(authLogin.value, password.value);
      else await cloud.login(authLogin.value, password.value);
    } finally {
      byId('auth-switch').disabled = false;
      authSubmit.textContent = registration ? 'Зарегистрироваться' : 'Войти';
    }
  });
});
byId('auth-form').addEventListener('input', () => message(accountNotice, ''));
byId('auth-switch').addEventListener('click', () => {
  registration = !registration;
  password.value = '';
  authScreen();
  authLogin.focus();
});
byId('create-widget').addEventListener('click', () => {
  pair = { owner: user.uid, partner: null, invite: null };
  saved = { widget: createWidget(), revision: 0 };
  showEditor(saved.widget, 0);
});
const importButton = byId('import-legacy');
importButton.addEventListener('click', () => action(importButton, () => {
  if (!legacy) return;
  if (legacy.raw) claimBrowserDraft(window.localStorage, user.uid, legacy.raw);
  pair = { owner: user.uid, partner: null, invite: null };
  saved = { widget: createWidget(), revision: 0 };
  showEditor(legacy.widget, 0, true);
}));
const joinButton = byId('join-widget');
joinButton.addEventListener('click', () => action(joinButton, async () => {
  const session = generation;
  const code = readInviteCode(new URL(location.href));
  await cloud.joinPair(user.uid, code);
  if (session === generation) {
    clearLink();
    await enterSession(user);
  }
}, error => message(accountNotice, error.code === 'permission-denied' ? 'Приглашение уже использовали или отозвали.' : explain(error))));
byId('dismiss-invite').addEventListener('click', () => {
  clearLink();
  byId('invite-warning').hidden = true;
});
byId('ignore-invite').addEventListener('click', () => { clearLink(); createScreen(); });
byId('retry-account').addEventListener('click', () => cloud ? enterSession(user) : location.reload());

byId('settings-button').addEventListener('click', () => {
  if (saved && pair && user && [pair.owner, pair.partner].includes(user.uid)) showEditor(saved.widget, saved.revision);
});
for (const id of ['sign-out', 'switch-account', 'change-login']) {
  const button = byId(id);
  button.addEventListener('click', () => {
    if (unsavedEditorChanges() && !window.confirm('Выйти без сохранения изменений?')) return;
    registration = false;
    password.value = '';
    authLogin.value = confirmPassword.value = '';
    action(button, () => cloud.logout(), error => message(byId('app-shell').hidden ? accountNotice : byId('widget-notice'), explain(error)));
  });
}

inviteButton.addEventListener('click', () => {
  updateInviteLink(pair.invite);
  message(inviteStatus, 'Партнёр сможет вступить с указанным логином. Отправь ссылку ему лично.');
  inviteDialog.showModal();
});
const makeInvite = byId('make-invite');
byId('invite-form').addEventListener('submit', event => {
  event.preventDefault();
  action(makeInvite, async () => {
    const session = generation;
    const code = await cloud.issueInvite(pairId, byId('invite-login').value);
    if (session === generation && inviteDialog.open && pair.partner === null) {
      updateInviteLink(code);
      message(inviteStatus, 'Ссылка готова.');
    }
  }, error => message(inviteStatus, explain(error)));
});
const revokeButton = byId('revoke-invite');
revokeButton.addEventListener('click', () => action(revokeButton, async () => {
  const session = generation;
  await cloud.revokeInvite(pairId);
  if (session === generation && inviteDialog.open) {
    updateInviteLink(null);
    message(inviteStatus, 'Приглашение отозвано.');
  }
}, error => message(inviteStatus, explain(error))));
byId('copy-share').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    message(inviteStatus, 'Ссылка скопирована.');
  } catch {
    shareUrl.focus();
    shareUrl.select();
    message(inviteStatus, 'Адрес выделен. Скопируй его вручную.');
  }
});

window.addEventListener('beforeunload', event => {
  if (unsavedEditorChanges() || momentChanged()) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener('offline', () => message(byId('widget-notice'), 'Нет подключения. Оставь страницу открытой и сохрани правки, когда появится интернет.'));
window.addEventListener('online', () => message(byId('widget-notice'), ''));
document.addEventListener('visibilitychange', tick);
window.addEventListener('pageshow', tick);

async function start() {
  const settings = backendSettings(new URL(location.href));
  if (!settings) return screen('setup', 'Виджет не подключён', 'Добавь настройки Firebase из инструкции к проекту.');
  try {
    const { connectCloud } = await import('./cloud.mjs?v=shared-1');
    cloud = connectCloud(settings);
    cloud.observeAuth(enterSession);
  } catch {
    screen('setup', 'Не удалось подключиться', 'Проверь интернет и обнови страницу.');
    byId('retry-account').hidden = false;
  }
}

start();
