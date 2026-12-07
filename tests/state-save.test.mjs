import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHostStateStore } from '../src/server/state-store.mjs';

test('backup retains the last committed revision, never a damaged primary', () => {
  const root = fs.mkdtempSync(join(tmpdir(), 'aru-backup-'));
  const statePath = join(root, 'state.json');
  const store = createHostStateStore({ statePath });
  let state = { revision: 1 };
  try {
    store.save(state);
    const first = fs.readFileSync(statePath, 'utf8');
    state = { revision: 2 };
    store.save(state);
    assert.equal(fs.readFileSync(`${statePath}.bak`, 'utf8'), first);
    const second = fs.readFileSync(statePath, 'utf8');
    fs.writeFileSync(statePath, '{damaged');
    state = { revision: 3 };
    store.save(state);
    assert.equal(fs.readFileSync(`${statePath}.bak`, 'utf8'), second);
    const third = fs.readFileSync(statePath, 'utf8');
    // Failed backup publication must prevent committing a new primary.
    fs.unlinkSync(`${statePath}.bak`);
    fs.mkdirSync(`${statePath}.bak`);
    state = { revision: 4 };
    assert.throws(() => store.save(state));
    assert.equal(fs.readFileSync(statePath, 'utf8'), third);
    fs.rmSync(`${statePath}.bak`, { recursive: true });
    store.save({ revision: 5 });
    assert.equal(fs.readFileSync(`${statePath}.bak`, "utf8"), third);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unchanged saves preserve the previous distinct backup and repair an externally damaged primary', t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'aru-distinct-'));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const statePath = join(root, 'state.json');
  const store = createHostStateStore({statePath});
  const first = {serverId:'fixture', revision:1, future:{value:'kept'}};
  const next = {...first, revision:2};
  store.save(first);
  store.save(next);
  const before = fs.statSync(statePath, {bigint:true});
  for (let i=0;i<20;i++) store.save(structuredClone(next));
  assert.equal(fs.statSync(statePath,{bigint:true}).ino,before.ino);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath+'.bak')),first);
  fs.writeFileSync(statePath,'{damaged');
  store.save(next);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath)),next);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath+'.bak')),first);
  fs.unlinkSync(statePath);
  store.save(next);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath)),next);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath+'.bak')),first);
});

test('legacy formatting, unknown fields and independent recovery bytes survive rotation', t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'aru-format-'));
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const statePath = join(root, 'state.json');
  const legacy = JSON.stringify({serverId:'fixture',future:{nested:'saved'}},null,2);
  fs.writeFileSync(statePath, legacy, {mode:0o600});
  const store = createHostStateStore({statePath});
  const state = store.load();
  store.save(state);
  assert.equal(fs.readFileSync(statePath+'.bak','utf8'),legacy);
  assert.deepEqual(JSON.parse(fs.readFileSync(statePath)).future,{nested:'saved'});
  fs.writeFileSync(statePath,'{broken');
  assert.equal(fs.readFileSync(statePath+'.bak','utf8'),legacy);
  store.save(state);
  assert.equal(fs.readFileSync(statePath+'.bak','utf8'),legacy);
  assert.equal(fs.readdirSync(root).filter(name=>name.endsWith('.tmp')).length,0);
});
