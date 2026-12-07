import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createReplicaRecordStore } from '../src/host/replica-record-store.mjs';
function fixture(t) { const root = mkdtempSync(join(tmpdir(), 'aru-receipts-')); t.after(() => rmSync(root, { recursive: true, force: true })); return root; }
const record = (id, state = 'completed') => ({ sourceCollaboratorId: 'phone', epoch: 1, deliveryId: `delivery_${id}`, createdAt: id, state, content: 'saved paid result '.repeat(100) });
test('legacy migration preserves every body and receipt and retires the old writer', t => {
  const root = fixture(t);
  const legacy = { replicas: [], executions: [record(1)], deliveries: [{ ...record(2), assistantContent: 'original', acknowledgedAt: 3 }] };
  const bytes = JSON.stringify(legacy); writeFileSync(join(root, 'ledger.json'), bytes);
  let store = createReplicaRecordStore(root);
  assert.equal(readFileSync(join(root, 'ledger.v1.backup.json'), 'utf8'), bytes);
  assert.throws(() => JSON.parse(readFileSync(join(root, 'ledger.json'))));
  assert.deepEqual(store.get('executions', 'phone', 1, 'delivery_1'), legacy.executions[0]);
  assert.equal(store.pending('deliveries', 'phone', 1).length, 0);
  assert.equal(store.get('deliveries', 'phone', 1, 'delivery_2').assistantContent, 'original');
  store = createReplicaRecordStore(root);
  assert.equal(store.indexed('executions', 'phone', 1).length, 1);
});
for (const point of ['after-journal', 'after-publication']) test(`restart replays durable storage transaction at ${point} without duplicate records`, t => {
  const root = fixture(t); let armed = false;
  let store = createReplicaRecordStore(root, { fault: p => { if (armed && p === point) throw new Error('crash'); } });
  const item = record(1, 'running'); store.put('executions', item); armed = true;
  assert.throws(() => store.commit({ ...store.ledger, marker: 'admitted' }), /crash/);
  assert.throws(() => store.pending('deliveries', 'phone', 1), /restart/);
  store = createReplicaRecordStore(root);
  assert.equal(store.ledger.marker, 'admitted');
  assert.deepEqual(store.running(), [item]);
  store.commit(store.ledger);
  assert.equal(createReplicaRecordStore(root).indexed('executions', 'phone', 1).length, 1);
});
test('interrupted migration resumes from untouched backup', t => {
  const root = fixture(t); const before = JSON.stringify({ replicas: [], executions: [record(1)], deliveries: [] });
  writeFileSync(join(root, 'ledger.json'), before);
  assert.throws(() => createReplicaRecordStore(root, { fault: () => { throw new Error('migration crash'); } }), /migration crash/);
  assert.equal(readFileSync(join(root, 'ledger.v1.backup.json'), 'utf8'), before);
  assert.equal(createReplicaRecordStore(root).indexed('executions', 'phone', 1).length, 1);
});
test('history bodies are paged and scheduler saves do not rewrite old records', t => {
  const root = fixture(t); let store = createReplicaRecordStore(root);
  for (let i = 1; i <= 120; i++) store.put('executions', record(i));
  store.commit(store.ledger);
  const file = join(root, 'records-v2/executions/phone/1/delivery_1.json');
  const inode = statSync(file).ino; let bodyReads = 0;
  store = createReplicaRecordStore(root, { onRead: path => { if (path.includes('/executions/')) bodyReads++; } });
  assert.equal(bodyReads, 0);
  const page = store.indexed('executions', 'phone', 1, { limit: 51 });
  assert.equal(bodyReads, 51); assert.equal(page[0].deliveryId, 'delivery_120');
  assert.equal(store.indexed('executions', 'other', 1).length, 0);
  store.commit({ ...store.ledger, changed: true });
  assert.equal(statSync(file).ino, inode);
  assert.equal(existsSync(join(root, 'records-v2/transaction.json')), false);
  assert.equal('executions' in store.ledger, false);
});
test('acknowledgement retains continuation until a newer replica reflects the result', t => {
  const root = fixture(t); const store = createReplicaRecordStore(root);
  const item = { ...record(1), sourceConversationId: 'conversation', replicaRevision: 2, assistantContent: 'keep me', acknowledgedAt: null };
  store.put('deliveries', item); store.commit(store.ledger);
  store.put('deliveries', { ...item, acknowledgedAt: 3 });
  store.retireContinuation('phone', 1, 2); store.commit(store.ledger);
  assert.equal(store.pending('deliveries', 'phone', 1).length, 0);
  assert.equal(store.continuation('phone', 1, 'conversation', 24).length, 1);
  store.retireContinuation('phone', 1, 3); store.commit(store.ledger);
  assert.equal(store.continuation('phone', 1, 'conversation', 24).length, 0);
  store.put('deliveries', { ...item, acknowledgedAt: 3 });
  store.retireContinuation('phone', 1, 3); store.commit(store.ledger);
  assert.equal(store.continuation('phone', 1, 'conversation', 24).length, 0);
  assert.equal(store.get('deliveries', 'phone', 1, item.deliveryId).assistantContent, 'keep me');
});
for (const point of ['after-journal', 'after-publication']) test(`rejected delivery stays terminal after ${point} and preserves unrelated results`, t => {
  const root = fixture(t); let armed = false;
  let store = createReplicaRecordStore(root, { fault: p => { if (armed && p === point) throw new Error('crash'); } });
  const bad = { ...record(1), sourceConversationId: 'chat', replicaRevision: 1 };
  const good = { ...record(2), sourceConversationId: 'chat', replicaRevision: 1 };
  store.put('deliveries', bad); store.put('deliveries', good); store.commit(store.ledger);
  store.recordDisposition({ ...bad, rejectedAt: 9 }, 1); armed = true;
  assert.throws(() => store.commit(store.ledger), /crash/);
  store = createReplicaRecordStore(root);
  assert.deepEqual(store.pending('deliveries', 'phone', 1).map(x => x.deliveryId), [good.deliveryId]);
  assert.deepEqual(store.continuation('phone', 1, 'chat', 24).map(x => x.deliveryId), [good.deliveryId]);
  const rejected = store.get('deliveries', 'phone', 1, bad.deliveryId);
  assert.equal(rejected.rejectedAt, 9);
  assert.equal(rejected.acknowledgedAt, undefined);
  assert.equal(rejected.content, bad.content);
});
for (const point of ['before-journal', 'after-journal', 'after-publication']) test(`same store recovers frozen transaction at ${point} and accepts new work`, t => {
  const root = fixture(t); let armed = false;
  const store = createReplicaRecordStore(root, { fault: p => { if (armed && p === point) throw new Error('disk failure'); } });
  const ledger = store.ledger;
  store.put('deliveries', record(1)); ledger.marker = 'accepted'; armed = true;
  assert.throws(() => store.commit(ledger), /disk failure/);
  ledger.marker = 'caller rolled back';
  assert.equal(store.needsRecovery(), true);
  assert.throws(() => store.get('deliveries', 'phone', 1, 'delivery_1'), /recovery/);
  assert.equal(store.recover(), true);
  assert.equal(store.ledger, ledger);
  assert.equal(ledger.marker, 'accepted');
  assert.deepEqual(store.get('deliveries', 'phone', 1, 'delivery_1'), record(1));
  assert.equal(store.recover(), false);
  armed = false;
  store.put('deliveries', { ...record(2), sourceCollaboratorId: 'other' }); store.commit(ledger);
  assert.equal(store.pending('deliveries', 'phone', 1).length, 1);
  assert.equal(store.pending('deliveries', 'other', 1).length, 1);
});

test('a receipt reads only its delivery and preserves unrelated continuation history', t => {
  const reads = [];
  const store = createReplicaRecordStore(fixture(t), { onRead: path => reads.push(path) });
  for (let id = 1; id <= 4; id++) {
    store.put('deliveries', { ...record(id), sourceConversationId: 'chat', replicaRevision: id === 1 ? undefined : 2 });
  }
  store.commit(store.ledger);
  reads.length = 0;
  for (const id of [1, 2, 3]) {
    const item = store.get('deliveries', 'phone', 1, 'delivery_' + id);
    store.recordDisposition({ ...item, acknowledgedAt: 5 }, id === 2 ? 3 : 2);
    store.commit(store.ledger);
  }
  assert.equal(reads.length, 3);
  assert.deepEqual(store.continuation('phone', 1, 'chat', 24).map(x => x.deliveryId), ['delivery_4', 'delivery_3']);
  assert.deepEqual(store.pending('deliveries', 'phone', 1).map(x => x.deliveryId), ['delivery_4']);
});
