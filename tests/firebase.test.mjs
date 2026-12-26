import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const project = 'demo-love-widget';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const local = /^(?:localhost|127\.0\.0\.1):\d{1,5}$/;
const emulators = local.test(authHost ?? '') && local.test(firestoreHost ?? '');
const path = `projects/${project}/databases/(default)/documents`;
const passphrase = 'Local-test-only-159!';

async function rest(url, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

async function auth(action, body) {
  const result = await rest(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:${action}?key=demo`, { body });
  assert.equal(result.status, 200, result.data.error?.message);
  return result.data;
}

async function account(email, verified = true) {
  let session = await auth('signUp', { email, password: passphrase, returnSecureToken: true });
  if (verified) {
    await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: session.idToken });
    const { data } = await rest(`http://${authHost}/emulator/v1/projects/${project}/oobCodes`);
    const code = data.oobCodes.find(item => item.email === email && item.requestType === 'VERIFY_EMAIL');
    assert.ok(code, 'email verification code from the Auth emulator');
    await auth('update', { oobCode: code.oobCode });
    session = await auth('signInWithPassword', { email, password: passphrase, returnSecureToken: true });
  }
  return { uid: session.localId, token: session.idToken };
}

function fields(values) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    if (value === null) return [key, { nullValue: null }];
    if (typeof value === 'boolean') return [key, { booleanValue: value }];
    if (typeof value === 'number') return [key, { integerValue: String(value) }];
    return [key, { stringValue: value }];
  }));
}

function put(location, values, exists) {
  const write = { update: { name: `${path}/${location}`, fields: fields(values) } };
  if (exists !== undefined) write.currentDocument = { exists };
  return write;
}

function remove(location) {
  return { delete: `${path}/${location}` };
}

const read = (location, token) => rest(`http://${firestoreHost}/v1/${path}/${location}`, { token });
const commit = (token, ...writes) => rest(`http://${firestoreHost}/v1/${path}:commit`, { token, body: { writes } });

function expectStatus(result, status) {
  assert.equal(result.status, status, result.data.error?.message);
}

function code() {
  return randomUUID().replaceAll('-', '').slice(0, 22);
}

test('private pair rules enforce verified identity, invite lifetime, two accounts and saved revisions', { skip: !emulators }, async (t) => {
  const id = randomUUID().slice(0, 8);
  const emails = ['owner', 'partner', 'stranger', 'unverified'].map(role => `${role}-${id}@example.test`);
  const [owner, partner, stranger, unverified] = await Promise.all(emails.map((email, i) => account(email, i !== 3)));
  const pairId = owner.uid;
  const pairPath = `pairs/${pairId}`;
  const widgetPath = `${pairPath}/data/widget`;
  const original = { owner: pairId, partner: null, invite: null };
  const payload = '{"version":1,"widget":{"names":["Аня","Женя"]}}';

  await t.test('creating a pair requires verified identity and commits its membership and first widget together', async () => {
    expectStatus(await commit(unverified.token, put(`pairs/${unverified.uid}`, { ...original, owner: unverified.uid })), 403);
    expectStatus(await commit(owner.token, put(pairPath, original, false)), 403);
    expectStatus(await commit(owner.token,
      put(pairPath, original, false), put(`members/${pairId}`, { pairId }, false), put(widgetPath, { payload, revision: 1 }, false)), 200);
  });

  let active;
  await t.test('only the verified intended account can read an active invite; the invite reveals no widget', async () => {
    const initial = code();
    expectStatus(await commit(owner.token, put(pairPath, { ...original, invite: initial }, true)), 403);
    expectStatus(await commit(owner.token,
      put(pairPath, { ...original, invite: initial }, true), put(`invites/${initial}`, { pairId, email: emails[1] }, false)), 200);
    for (const token of [undefined, stranger.token, unverified.token]) {
      expectStatus(await read(`invites/${initial}`, token), 403);
      expectStatus(await read(widgetPath, token), 403);
    }
    expectStatus(await read(`invites/${initial}`, partner.token), 200);
    expectStatus(await read(widgetPath, partner.token), 403);
    expectStatus(await read('pairs', partner.token), 403);
    active = code();
    expectStatus(await commit(owner.token,
      put(pairPath, { ...original, invite: active }, true), put(`invites/${active}`, { pairId, email: emails[1] }, false),
      remove(`invites/${initial}`)), 200);
    expectStatus(await read(`invites/${initial}`, partner.token), 403);
  });

  await t.test('joining consumes the invite exactly once and cannot exceed a pair', async () => {
    const join = (account) => commit(account.token,
      put(pairPath, { ...original, partner: account.uid }, true), put(`members/${account.uid}`, { pairId }, false),
      remove(`invites/${active}`));
    expectStatus(await join(stranger), 403);
    expectStatus(await commit(owner.token, put(pairPath, { ...original, partner: stranger.uid }, true)), 403);
    const results = await Promise.all([join(partner), join(partner)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 403]);
    expectStatus(await read(widgetPath, partner.token), 200);
    expectStatus(await read(`invites/${active}`, partner.token), 403);
    expectStatus(await read(widgetPath, stranger.token), 403);
    const next = code();
    expectStatus(await commit(owner.token, put(pairPath, { owner: pairId, partner: partner.uid, invite: next }, true),
      put(`invites/${next}`, { pairId, email: emails[2] }, false)), 403);
    expectStatus(await commit(partner.token, put(`members/${partner.uid}`, { pairId: partner.uid }, true)), 403);
  });

  await t.test('both members can save exactly the next revision, with only one winner per revision', async () => {
    const next = { payload: payload.replace('Аня', 'Анна'), revision: 2 };
    expectStatus(await commit(stranger.token, put(widgetPath, next, true)), 403);
    expectStatus(await commit(partner.token, put(widgetPath, next, true)), 200);
    const copy = await read(widgetPath, owner.token);
    expectStatus(copy, 200);
    assert.equal(copy.data.fields.payload.stringValue, next.payload);
    assert.equal(copy.data.fields.revision.integerValue, '2');
    expectStatus(await commit(owner.token, put(widgetPath, { payload, revision: 2 }, true)), 403);
    expectStatus(await commit(owner.token, put(widgetPath, { payload: 'я'.repeat(380_000), revision: 3 }, true)), 403);
    expectStatus(await commit(owner.token, put(widgetPath, { payload, revision: 3 }, true)), 200);
    const writes = await Promise.all([owner, partner].map(actor => commit(actor.token, put(widgetPath, { payload, revision: 4 }, true))));
    assert.deepEqual(writes.map(result => result.status).sort(), [200, 403]);
    expectStatus(await commit(partner.token, remove(widgetPath)), 403);
    expectStatus(await commit(partner.token, put(pairPath, { owner: partner.uid, partner: owner.uid, invite: null }, true)), 403);
  });

  const feed = `${pairPath}/moments`;
  const row = `${feed}/first`;
  const entry = { author: partner.uid, date: '2024-02-29', title: 'Первый снег', note: '', ownerHeart: false, partnerHeart: false, revision: 1 };
  await t.test('each member can add and read events, with no third-party or anonymous access', async () => {
    expectStatus(await commit(partner.token, put(row, entry, false)), 200);
    expectStatus(await commit(owner.token, put(`${feed}/second`, {...entry, author: owner.uid}, false)), 200);
    for (const actor of [partner, owner]) {
      expectStatus(await read(row, actor.token), 200);
      expectStatus(await read(feed, actor.token), 200);
    }
    for (const token of [undefined, stranger.token, unverified.token]) {
      expectStatus(await read(row, token), 403);
      expectStatus(await read(feed, token), 403);
      expectStatus(await commit(token, put(`${feed}/third`, { ...entry, author: stranger.uid }, false)), 403);
      expectStatus(await commit(token, remove(row)), 403);
    }
  });
  await t.test('event fields are validated and initial reactions are empty', async () => {
    for (const bad of [{ author: owner.uid }, {date:'2025-02-29'}, {date:'2020-13-12'}, {title:'   '}, {title:'a'.repeat(81)}, {note:'a'.repeat(501)}, {ownerHeart:true}, {extra:'value'}, {revision:2}]) {
      expectStatus(await commit(partner.token, put(`${feed}/other`, {...entry,...bad}, false)), 403);
    }
  });
  await t.test('only the author changes or removes text and each person controls their own heart', async () => {
    const liked = { ...entry, ownerHeart: true };
    const both = { ...liked, partnerHeart: true };
    expectStatus(await commit(partner.token, put(row, liked, true)), 403);
    expectStatus(await commit(owner.token, put(row, liked, true)), 200);
    expectStatus(await commit(owner.token, put(row, both, true)), 403);
    expectStatus(await commit(partner.token, put(row, both, true)), 200);
    const updated = { ...both, revision: 2, title: 'Снегопад' };
    expectStatus(await commit(owner.token, put(row, updated, true)), 403);
    expectStatus(await commit(partner.token, put(row, { ...updated, ownerHeart: false }, true)), 403);
    expectStatus(await commit(partner.token, put(row, { ...updated, author: owner.uid }, true)), 403);
    expectStatus(await commit(partner.token, put(row, updated, true)), 200);
    expectStatus(await commit(partner.token, put(row, { ...updated, title: 'Другое' }, true)), 403);
    expectStatus(await commit(owner.token, remove(row)), 403);
    expectStatus(await commit(partner.token, remove(row)), 200);
  });
});

test('username/password accounts can join without email verification and other logins cannot', { skip: !emulators }, async () => {
  const suffix = randomUUID().slice(0, 8);
  const alias = login => `${login}-${suffix}@login.love-widget.invalid`;
  const addresses = [alias('owner'), alias('partner'), alias('third'), `false-${suffix}@login.love-widget.invalid.example`];
  const [owner, partner, third, lookalike] = await Promise.all(addresses.map(email => account(email, false)));
  const pairId = owner.uid;
  const pairPath = `pairs/${pairId}`;
  const widgetPath = `${pairPath}/data/widget`;
  const bare = { owner: owner.uid, partner: null, invite: null };
  const payload = '{"version":1,"widget":{"names":["Автор","Партнёр"]}}';
  expectStatus(await read(`members/${lookalike.uid}`, lookalike.token), 403);
  expectStatus(await commit(owner.token,
    put(pairPath, bare, false), put(`members/${owner.uid}`, { pairId }, false), put(widgetPath, { payload, revision: 1 }, false)), 200);
  const link = code();
  expectStatus(await commit(owner.token, put(pairPath, { ...bare, invite: link }, true),
    put(`invites/${link}`, { pairId, email: addresses[1] }, false)), 200);
  expectStatus(await read(`invites/${link}`, third.token), 403);
  expectStatus(await read(widgetPath, partner.token), 403);
  expectStatus(await read(`invites/${link}`, partner.token), 200);
  const join = actor => commit(actor.token, put(pairPath, { ...bare, partner: actor.uid }, true),
    put(`members/${actor.uid}`, { pairId }, false), remove(`invites/${link}`));
  expectStatus(await join(third), 403);
  expectStatus(await join(partner), 200);
  expectStatus(await read(widgetPath, partner.token), 200);
  expectStatus(await join(third), 403);
  expectStatus(await read(widgetPath, third.token), 403);
});
