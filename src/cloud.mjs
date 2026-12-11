import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js';
import {
  connectFirestoreEmulator, doc, getDocFromServer, getFirestore, onSnapshot, runTransaction,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js';
import { decodeWidget, encodeWidget, loginAddress, newInviteCode, signInAddress } from './sync.mjs?v=login-1';

export function connectCloud({ config, emulator }) {
  if (!document.getElementById('auth-login')) {
    void import('./app.mjs?v=login-1');
    throw new Error('Обнови страницу для входа по логину.');
  }
  const app = initializeApp(config);
  const auth = getAuth(app);
  auth.languageCode = 'ru';
  const db = getFirestore(app);
  if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const memberRef = uid => doc(db, 'members', uid);
  const pairRef = pairId => doc(db, 'pairs', pairId);
  const widgetRef = pairId => doc(db, 'pairs', pairId, 'data', 'widget');
  const inviteRef = code => doc(db, 'invites', code);

  function record(ref, next, onError, transform = data => data) {
    return onSnapshot(ref, snapshot => {
      try {
        if (!snapshot.exists()) throw new Error('Данные виджета недоступны.');
        next(transform(snapshot.data()));
      } catch (error) {
        onError(error);
      }
    }, onError);
  }

  return {
    observeAuth: callback => onAuthStateChanged(auth, callback),
    login: (login, password) => signInWithEmailAndPassword(auth, signInAddress(login), password),
    logout: () => signOut(auth),
    register: (login, password) => createUserWithEmailAndPassword(auth, loginAddress(login), password),

    async getMember(uid) {
      const snapshot = await getDocFromServer(memberRef(uid));
      return snapshot.exists() ? snapshot.data() : null;
    },
    createPair(uid, widget) {
      const payload = encodeWidget(widget);
      return runTransaction(db, async tx => {
        const membership = await tx.get(memberRef(uid));
        if (membership.exists()) throw new Error('У аккаунта уже есть виджет. Если нужно, скачай копию черновика и открой сайт заново.');
        tx.set(memberRef(uid), { pairId: uid });
        tx.set(pairRef(uid), { owner: uid, partner: null, invite: null });
        tx.set(widgetRef(uid), { payload, revision: 1 });
        return uid;
      });
    },
    issueInvite(pairId, login) {
      const email = loginAddress(login);
      if (email === auth.currentUser?.email?.toLowerCase()) throw new Error('Укажи логин партнёра.');
      const code = newInviteCode();
      return runTransaction(db, async tx => {
        const pair = (await tx.get(pairRef(pairId))).data();
        if (!pair || pair.partner !== null) throw new Error('Партнёр уже подключён.');
        if (pair.invite) tx.delete(inviteRef(pair.invite));
        tx.set(inviteRef(code), { pairId, email });
        tx.update(pairRef(pairId), { invite: code });
        return code;
      });
    },
    revokeInvite(pairId) {
      return runTransaction(db, async tx => {
        const pair = (await tx.get(pairRef(pairId))).data();
        if (!pair?.invite) return;
        tx.delete(inviteRef(pair.invite));
        tx.update(pairRef(pairId), { invite: null });
      });
    },
    async getInvite(code) {
      const snapshot = await getDocFromServer(inviteRef(code));
      return snapshot.exists() ? snapshot.data() : null;
    },
    joinPair(uid, code) {
      return runTransaction(db, async tx => {
        const membership = await tx.get(memberRef(uid));
        if (membership.exists()) return membership.data().pairId;
        const invitation = (await tx.get(inviteRef(code))).data();
        if (!invitation) throw new Error('Приглашение больше не действует.');
        const { pairId } = invitation;
        tx.set(memberRef(uid), { pairId });
        tx.update(pairRef(pairId), { partner: uid, invite: null });
        tx.delete(inviteRef(code));
        return pairId;
      });
    },
    watchPair: (pairId, next, error) => record(pairRef(pairId), next, error),
    watchWidget: (pairId, next, error) => record(widgetRef(pairId), next, error, data => ({ widget: decodeWidget(data.payload), revision: data.revision })),
    saveWidget(pairId, widget, expectedRevision) {
      const payload = encodeWidget(widget);
      return runTransaction(db, async tx => {
        const current = (await tx.get(widgetRef(pairId))).data();
        if (!current || current.revision !== expectedRevision) {
          throw new Error('Виджет уже обновлён на другом устройстве. Скачай копию своего черновика перед тем, как открыть настройки заново.');
        }
        tx.update(widgetRef(pairId), { payload, revision: expectedRevision + 1 });
      });
    },
  };
}
