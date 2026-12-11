import { backendSettings } from './firebase-config.mjs';
import { configureEditor, resetEditor, showEditor, unsavedEditorChanges } from './editor.mjs';
import { readShare } from './share.mjs';
import { claimBrowserDraft, cleanEmail, inviteHref, privateWidget, readBrowserDraft, readInviteCode } from './sync.mjs';
import { renderWidget, updateClock } from './view.mjs';
import { createWidget } from './widget.mjs';

const byId = id => document.getElementById(id);
const inviteDialog = byId('invite-dialog');
const password = byId('auth-password');
const authEmail = byId('auth-email');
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
    case 'auth/user-not-found': return 'Проверь почту и пароль.';
    case 'auth/email-already-in-use': return 'Используй вход или восстановление пароля.';
    case 'auth/weak-password': return 'Выбери более длинный пароль.';
    case 'auth/invalid-email': return 'Проверь адрес электронной почты.';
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
  byId('verify-actions').hidden = mode !== 'verify';
  byId('create-actions').hidden = mode !== 'create';
  byId('join-actions').hidden = mode !== 'join';
  byId('switch-account').hidden = !user || mode === 'loading';
  byId('retry-account').hidden = mode !== 'error';
}

function authScreen() {
  const invitation = readInviteCode(new URL(location.href));
  screen('auth', registration ? 'Регистрация' : 'Вход', invitation ? 'Войди с почтой, на которую тебя пригласили.' : '');
  byId('auth-submit').textContent = registration ? 'Зарегистрироваться' : 'Войти';
  byId('auth-switch').textContent = registration ? 'Уже есть аккаунт' : 'Создать аккаунт';
  byId('reset-password').hidden = registration;
  password.autocomplete = registration ? 'new-password' : 'current-password';
  password.minLength = registration ? 10 : 1;
}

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

function returnUrl() {
  const url = new URL(location.href);
  url.hash = '';
  return url.href;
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
  byId('invite-email').value = '';
  updateInviteLink(null);
  message(byId('widget-notice'), '');
  resetEditor();
  renderWidget(createWidget());
}

function renderReady() {
  if (!pair || !saved) return;
  byId('account-panel').hidden = true;
  byId('app-shell').hidden = false;
  const owner = user.uid === pair.owner;
  byId('settings-button').hidden = !owner;
  inviteButton.hidden = !owner || pair.partner !== null || saved.widget.start === null;
  if (inviteButton.hidden && inviteDialog.open) inviteDialog.close();
  byId('connection-label').textContent = pair.partner || !owner ? '' : 'Партнёр ещё не подключён';
  renderWidget(preview ?? saved.widget);
  tick();
}

function watchPair(member, session, openEditor) {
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
    if (pair && saved && openEditor && user.uid === pair.owner) {
      openEditor = false;
      showEditor(saved.widget, saved.revision);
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
      received();
    }, failed),
  ];
}

async function enterSession(account, openEditor = false) {
  resetSession();
  const session = generation;
  user = account;
  if (!user) return authScreen();
  password.value = '';
  if (!user.emailVerified) return screen('verify', 'Подтверди почту', `Открой письмо на ${user.email} и перейди по ссылке.`);
  screen('loading', 'Загрузка виджета…');
  try {
    const member = await cloud.getMember(user.uid);
    if (session !== generation) return;
    if (member) {
      if (new URL(location.href).searchParams.has('i')) clearLink();
      watchPair(member, session, openEditor);
      return;
    }
    const url = new URL(location.href);
    const code = readInviteCode(url);
    if (!code) {
      return createScreen(url.searchParams.has('i') ? 'Ссылка-приглашение неполная.' : '');
    }
    const invitation = await cloud.getInvite(code);
    if (session !== generation) return;
    if (invitation) screen('join', 'Вступить в виджет?', `Приглашение для ${user.email}.`);
    else createScreen('Приглашение больше не действует.');
  } catch (error) {
    if (session !== generation) return;
    if (error.code === 'permission-denied' && readInviteCode(new URL(location.href))) {
      createScreen('Приглашение больше не действует или привязано к другой почте.');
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
  async save(widget, revision) {
    const session = generation;
    try {
      if (revision === 0) {
        await cloud.createPair(user.uid, widget);
        if (session === generation) {
          clearLink();
          await enterSession(user);
        }
        return;
      }
      await cloud.saveWidget(pairId, widget, revision);
      if (session === generation && saved.revision <= revision) {
        saved = { widget, revision: revision + 1 };
        renderReady();
      }
    } catch (error) { throw new Error(explain(error)); }
  },
});

const authSubmit = byId('auth-submit');
byId('auth-form').addEventListener('submit', event => {
  event.preventDefault();
  message(accountNotice, '');
  action(authSubmit, async () => {
    if (registration) await cloud.register(authEmail.value, password.value, returnUrl());
    else await cloud.login(authEmail.value, password.value);
  });
});
byId('auth-switch').addEventListener('click', () => {
  registration = !registration;
  authScreen();
});
const resetButton = byId('reset-password');
resetButton.addEventListener('click', () => action(resetButton, async () => {
  const email = cleanEmail(authEmail.value);
  try { await cloud.resetPassword(email, returnUrl()); }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error; }
  message(accountNotice, 'Если аккаунт существует, на эту почту придёт письмо для восстановления.');
}));

const verifyButton = byId('verify-email');
verifyButton.addEventListener('click', () => action(verifyButton, async () => {
  const session = generation;
  const account = await cloud.refreshUser(user);
  if (session !== generation) return;
  if (account.emailVerified) await enterSession(account);
  else message(accountNotice, 'Почта ещё не подтверждена. Проверь письмо.');
}));
const resendButton = byId('resend-verification');
resendButton.addEventListener('click', () => action(resendButton, async () => {
  await cloud.resendVerification(user, returnUrl());
  message(accountNotice, 'Письмо отправлено.');
}));

const createButton = byId('create-widget');
createButton.addEventListener('click', () => action(createButton, async () => {
  const session = generation;
  await cloud.createPair(user.uid, createWidget());
  if (session === generation) {
    clearLink();
    await enterSession(user, true);
  }
}));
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
byId('ignore-invite').addEventListener('click', () => { clearLink(); createScreen(); });
byId('retry-account').addEventListener('click', () => enterSession(user));

byId('settings-button').addEventListener('click', () => {
  if (saved && pair?.owner === user?.uid) showEditor(saved.widget, saved.revision);
});
for (const id of ['sign-out', 'switch-account']) {
  const button = byId(id);
  button.addEventListener('click', () => {
    if (unsavedEditorChanges() && !window.confirm('Выйти без сохранения изменений?')) return;
    registration = false;
    password.value = '';
    action(button, () => cloud.logout(), error => message(byId('app-shell').hidden ? accountNotice : byId('widget-notice'), explain(error)));
  });
}

inviteButton.addEventListener('click', () => {
  updateInviteLink(pair.invite);
  message(inviteStatus, 'Партнёр сможет вступить с указанной почтой.');
  inviteDialog.showModal();
});
const makeInvite = byId('make-invite');
byId('invite-form').addEventListener('submit', event => {
  event.preventDefault();
  action(makeInvite, async () => {
    const email = cleanEmail(byId('invite-email').value);
    if (email === user.email.toLowerCase()) throw new Error('Укажи почту партнёра.');
    const session = generation;
    const code = await cloud.issueInvite(pairId, email);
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

document.addEventListener('visibilitychange', tick);
window.addEventListener('pageshow', tick);

async function start() {
  const settings = backendSettings(new URL(location.href));
  if (!settings) return screen('setup', 'Виджет не подключён', 'Добавь настройки Firebase из инструкции к проекту.');
  try {
    const { connectCloud } = await import('./cloud.mjs');
    cloud = connectCloud(settings);
    cloud.observeAuth(enterSession);
  } catch {
    screen('setup', 'Не удалось подключиться', 'Обнови страницу. Если ошибка повторится, проверь настройки Firebase.');
  }
}

start();
