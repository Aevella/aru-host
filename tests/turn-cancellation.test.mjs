import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollaboratorConversationHost } from '../collaborator-conversations.mjs';
function fixture(t, { start, interrupt, executeTool, onTurnSettled, lookup } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'aru-turn-cancel-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = [], handlers = []; let sequence = 0;
  const host = createCollaboratorConversationHost({ dataDir: root, onTurnSettled, cancellationWaitMs: 15,
    driverForCollaborator: () => ({ status: () => 'ready', startTurn: async options => { handlers.push(options.handler); return start ? start() : { threadId: 'thread', turnId: `turn${++sequence}` }; }, interrupt: interrupt ?? (async () => {}) }),
    collaboratorForId: lookup ?? (id => ({ collaboratorId: id, displayName: id, driverId: 'codex', approvalMode: "always_allow" })),
    readJSONBody: async req => req.body, sendJSON: (res, status, body) => Object.assign(res, { status, body }),
    HttpError: class extends Error { constructor(status, code, message) { super(message); Object.assign(this, { status, code }); } },
    toolCatalog: () => [{ name: 'work', annotations: { readOnlyHint: false }, inputSchema: {} }],
    executeTool: executeTool ?? (async () => ({})), defer: fn => queue.push(fn),
  });
  const call = async (method, path, body) => { const res = {}; await host.route({ method, body }, res, path, () => ({ deviceId: 'test' })); return res.body; };
  return { host, call, queue, handlers, async conversation() {
    const base = '/aru/v1/hosted-collaborators/a/conversations';
    const c = await call('POST', base, { title: 'Test' }); return `${base}/${c.conversationId}`;
  }, async send(path, id) { return call('POST', `${path}/messages`, { text: 'work', clientRequestId: id }); },
  async stop(path) { const c = await call('GET', path); return call('POST', `${path}/turns/${c.activeTurn.turnId}/cancel`); } };
}
test('cancel while driver starts waits for its identity then stops it; late callbacks cannot hit retry', async t => {
  let ready; const stops = [];
  const f = fixture(t, { start: () => new Promise(resolve => { ready = resolve; }), interrupt: async (...args) => stops.push(args) });
  const path = await f.conversation(); await f.send(path, 'first'); const starting = f.queue.shift()();
  await Promise.resolve(); const stop = f.stop(path);
  await new Promise(resolve => setImmediate(resolve)); ready({ threadId: 'thread', turnId: 'one' });
  await starting; assert.equal((await stop).activeTurn.state, 'interrupted');
  assert.deepEqual(stops, [['thread', 'one']]);
  await f.send(path, 'second');
  await f.handlers[0].onNotification('item/agentMessage/delta', { delta: 'late old text' });
  const fresh = await f.call('GET', path);
  assert.equal(fresh.activeTurn.state, 'queued'); assert.ok(fresh.messages.every(m => !m.content.includes('late old text')));
});
test('unacknowledged cancellation remains retryable and does not free the occupied turn', async t => {
  let count = 0;
  const f = fixture(t, { interrupt: async () => { if (++count === 1) throw new Error('no acknowledgement'); } });
  const path = await f.conversation(); await f.send(path, 'first'); await f.queue.shift()();
  const failed = await f.stop(path); assert.equal(failed.activeTurn.cancellation.status, 'failed'); assert.equal(failed.activeTurn.canCancel, true);
  await assert.rejects(f.send(path, 'second'));
  assert.equal((await f.stop(path)).activeTurn.state, 'interrupted');
  await f.send(path, 'second');
});
test('tool cancellation signals the exact attempt and waits for real side effect completion', async t => {
  let finish, signal;
  const f = fixture(t, { executeTool: async (_, __, ___, ____, context) => { signal = context.signal; return new Promise(resolve => { finish = resolve; }); } });
  const path = await f.conversation(); await f.send(path, 'first'); await f.queue.shift()();
  const tool = f.handlers[0].onToolCall({ tool: 'work' }); const rejection = assert.rejects(tool);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await f.call('GET', path)).activeTurn.canCancel, true);
  const stopped = await f.stop(path);
  assert.equal(signal.aborted, true); assert.equal(stopped.activeTurn.cancellation.status, 'failed');
  finish({}); await rejection; await new Promise(resolve => setImmediate(resolve));
  assert.equal((await f.call('GET', path)).activeTurn.state, 'interrupted');
  await f.send(path, 'second');
});


test('initiative recovery reads the matching execution and never adopts an older attempt', async t => {
  const f = fixture(t);
  const rule = { ruleId: 'hostinitiative_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    runningAt: Date.now(), title: 'rule', seed: 'hello', conversationMode: 'follow_latest' };
  const c = f.host.runProactive({ collaboratorId: 'a', displayName: 'A', driverId: 'codex', approvalMode: 'always_allow' }, rule);
  rule.runningConversationId = c.conversationId;
  assert.equal(f.host.initiativeOutcome('a', rule), null);
  await f.queue.shift()();
  assert.equal(f.host.initiativeOutcome('a', rule), null);
  await f.stop(`/aru/v1/hosted-collaborators/a/conversations/${c.conversationId}`);
  assert.equal(f.host.initiativeOutcome('a', rule).outcome, 'interrupted');
  assert.equal(f.host.initiativeOutcome('a', { ...rule, runningAt: c.activeTurn.createdAt + 1 }).outcome, 'failed');
});

test('concurrent messages cannot overwrite an accepted turn', async t => {
  const f = fixture(t);
  const path = await f.conversation();
  const first = f.send(path, 'first');
  await assert.rejects(f.send(path, 'second'), { code: 'conversation.turn_active' });
  const current = await f.call('GET', path);
  assert.equal(current.activeTurn.turnId, (await first).activeTurn.turnId);
  assert.equal(f.queue.length, 1);
});

test('a concurrent rename cannot roll back an accepted message', async t => {
  const f = fixture(t);
  const path = await f.conversation();
  const { revision } = await f.call('GET', path);
  const first = f.send(path, 'first');
  await assert.rejects(f.call('PUT', path, { expectedRevision: revision, title: 'Changed' }),
    { code: 'conversation.revision_conflict' });
  assert.equal((await f.call('GET', path)).activeTurn.turnId, (await first).activeTurn.turnId);
});

test('a late message cannot reopen an archived conversation', async t => {
  const f = fixture(t);
  const path = await f.conversation();
  const { revision } = await f.call('GET', path);
  const archived = f.call('DELETE', path, { expectedRevision: revision });
  await assert.rejects(f.send(path, 'late'), { code: 'conversation.archived' });
  await archived;
  assert.ok((await f.call('GET', path)).archivedAt);
  assert.equal(f.queue.length, 0);
});

test('a throwing settlement listener cannot strand a completed turn', async t => {
  const f = fixture(t, { onTurnSettled() { throw new Error('offline'); } });
  const path = await f.conversation();
  await f.send(path, 'first');
  await f.queue.shift()();
  await f.handlers[0].onNotification('turn/completed', { turn: { status: 'completed' } });
  assert.equal((await f.call('GET', path)).activeTurn.state, 'completed');
  await f.send(path, 'second');
  await f.queue.shift()();
  assert.equal(f.handlers.length, 2);
});

for (const action of ['create', 'send', 'rename']) {
  test('retired collaborator rejects delayed ' + action, async t => {
    let retired = false;
    const f = fixture(t, { lookup(id) {
      if (retired) throw Object.assign(new Error('retired'), { code: 'collaborator.unknown' });
      return { collaboratorId: id, displayName: id, driverId: 'codex' };
    } });
    const path = await f.conversation();
    const { revision } = await f.call('GET', path);
    const request = action === 'create' ? f.conversation() : action === 'send' ? f.send(path, 'late')
      : f.call('PUT', path, { expectedRevision: revision, title: 'Late' });
    retired = true;
    await assert.rejects(request, { code: 'collaborator.unknown' });
    assert.equal(f.queue.length, 0);
  });
}

test('bulk stop leaves a replacement turn alone while waiting on another driver', async t => {
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture(t, { interrupt: async (_, id) => { entered(id); await gate; } });
  const paths = [await f.conversation(), await f.conversation()];
  for (const path of paths) {
    await f.send(path, 'first');
    await f.queue.shift()();
  }
  const stopping = f.host.stopActiveTurns('a', { deviceId: 'test' });
  const other = (await waiting) === 'turn1' ? 1 : 0;
  await f.handlers[other].onNotification('turn/completed', { turn: { status: 'completed' } });
  await f.send(paths[other], 'replacement');
  release();
  await stopping;
  assert.equal((await f.call('GET', paths[other])).activeTurn.state, 'queued');
  assert.equal(f.host.hasActiveTurns('a'), true);
});
