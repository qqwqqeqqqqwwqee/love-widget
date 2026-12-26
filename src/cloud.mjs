import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js';
import {
  collection, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, increment, onSnapshot, runTransaction,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js';
import { decodeWidget, encodeWidget, loginAddress, mergeWidget, newInviteCode, signInAddress } from './sync.mjs?v=shared-1';
import { momentFields } from './moments.mjs';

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
  const moments = pairId => collection(db, 'pairs', pairId, 'moments');

  function write(operation) {
    if (!navigator.onLine) throw new Error('Нет подключения. Повтори сохранение, когда появится интернет.');
    return runTransaction(db, operation);
  }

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
      return write(async tx => {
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
      return write(async tx => {
        const pair = (await tx.get(pairRef(pairId))).data();
        if (!pair || pair.partner !== null) throw new Error('Партнёр уже подключён.');
        if (pair.invite) tx.delete(inviteRef(pair.invite));
        tx.set(inviteRef(code), { pairId, email });
        tx.update(pairRef(pairId), { invite: code });
        return code;
      });
    },
    revokeInvite(pairId) {
      return write(async tx => {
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
      return write(async tx => {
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
    saveWidget(pairId, widget, base) {
      const ref = widgetRef(pairId);
      return write(async tx => {
        const current = (await tx.get(ref)).data();
        if (!current) throw new Error('Виджет недоступен.');
        let next = widget;
        if (current.revision !== base.revision) {
          const remote = decodeWidget(current.payload);
          const merged = mergeWidget(base.widget, widget, remote);
          if (merged.conflicts.length) return { ...merged, remote, revision: current.revision };
          next = merged.widget;
        }
        const revision = current.revision + 1;
        // Apply +1 on the server. On a race, the transaction's read precondition
        // triggers a retry and a fresh merge without a rule rejecting the stale counter.
        tx.update(ref, { payload: encodeWidget(next), revision: increment(1) });
        return { widget: next, revision };
      });
    },
    watchMoments(pairId, next, error) {
      return onSnapshot(moments(pairId), snapshot => {
        next(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
      }, error);
    },
    saveMoment(pairId, original, fields) {
      const data = momentFields(fields);
      const author = auth.currentUser.uid;
      const ref = original ? doc(moments(pairId), original.id) : doc(moments(pairId));
      return write(async tx => {
        if (!original) {
          tx.set(ref, { ...data, author, ownerHeart: false, partnerHeart: false, revision: 1 });
          return;
        }
        const current = (await tx.get(ref)).data();
        if (current?.revision !== original.revision) throw new Error('Событие изменилось. Открой его заново.');
        tx.update(ref, { ...data, revision: increment(1) });
      });
    },
    deleteMoment(pairId, original) {
      const ref = doc(moments(pairId), original.id);
      return write(async tx => {
        const current = (await tx.get(ref)).data();
        if (!current) return;
        if (current.revision !== original.revision) throw new Error('Событие изменилось. Открой его заново.');
        tx.delete(ref);
      });
    },
    toggleHeart(pairId, id) {
      const ref = doc(moments(pairId), id);
      const key = auth.currentUser.uid === pairId ? 'ownerHeart' : 'partnerHeart';
      return write(async tx => {
        const row = (await tx.get(ref)).data();
        if (!row) throw new Error('Событие уже удалено.');
        tx.update(ref, { [key]: !row[key] });
      });
    },
  };
}
