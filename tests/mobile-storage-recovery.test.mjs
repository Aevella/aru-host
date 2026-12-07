import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMobileCollaboratorReplicaHost } from '../mobile-collaborator-replicas.mjs';
test('known unstarted admission executes once after storage repair, then sibling work continues', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aru-mobile-recovery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'mobile-collaborator-replicas'); mkdirSync(folder);
  const replicas = ['first', 'sibling'].map(sourceCollaboratorId => ({ sourceCollaboratorId, epoch: 1, revision: 1,
    executorHostCollaboratorId: 'executor', conversations: [], rules: [{ ruleId: 'rule', sourceVersion: 'v1', enabled: true, nextFireAt: 1, recurrenceMinutes: null }] }));
  writeFileSync(join(folder, 'ledger.json'), JSON.stringify({ replicas, executions: [], deliveries: [] }));
  const calls = []; let callback;
  const host = createMobileCollaboratorReplicaHost({ dataDir: root, now: () => 10,
    collaboratorForId: () => ({}), trigger: (_, replica) => calls.push(replica.sourceCollaboratorId),
    setTimer: fn => { callback = fn; return 1; }, clearTimer() {} });
  t.after(() => host.stop());
  const scheduler = join(folder, 'records-v2/scheduler.json'); const original = readFileSync(scheduler);
  await host.start(); rmSync(scheduler); mkdirSync(scheduler);
  await host.runDue(); assert.deepEqual(calls, []);
  await host.runDue(); assert.deepEqual(calls, [], "persistent storage failure must not dispatch");
  rmSync(scheduler, { recursive: true }); writeFileSync(scheduler, original);
  callback(); await host.runDue();
  assert.deepEqual(calls, ['first', 'sibling']);
  await host.runDue(); assert.deepEqual(calls, ['first', 'sibling']);
  const records = join(folder, 'records-v2/executions/first/1');
  const first = JSON.parse(readFileSync(join(records, readdirSync(records)[0])));
  assert.equal(first.state, 'running');
  const saved = JSON.parse(readFileSync(scheduler));
  assert.equal(saved.replicas[0].rules[0].inFlightDeliveryId, first.deliveryId);
  assert.equal(saved.replicas[0].rules[0].nextFireAt, null);
});

for (const fault of ['unreadable', 'invalid-context']) {
  test('isolated recovery preserves an uncertain result and permits sibling work: ' + fault, async t => {
    const root = mkdtempSync(join(tmpdir(), 'aru-evidence-'));
    t.after(() => rmSync(root, {recursive:true,force:true}));
    const folder = join(root, 'mobile-collaborator-replicas');
    mkdirSync(folder);
    const replicas = ['blocked','ready','due'].map(sourceCollaboratorId => ({
      sourceCollaboratorId, epoch:1, revision:1, executorHostCollaboratorId:'executor', conversations:[],
      rules:[{ruleId:'rule',sourceVersion:'one',enabled:true,
        nextFireAt:sourceCollaboratorId === 'due' ? 1 : null,
        inFlightDeliveryId:sourceCollaboratorId === 'due' ? null : 'old'}],
    }));
    writeFileSync(join(folder,'ledger.json'),JSON.stringify({replicas,executions:[],deliveries:[]}));
    let clock=10, repaired=false;
    const calls=[];
    const options={dataDir:root,now:()=>clock,collaboratorForId:()=>({}),
      setTimer:()=>1,clearTimer(){},trigger:(_,r)=>calls.push(r.sourceCollaboratorId),
      recoverDelivery(source,deliveryId,executionEpoch) {
        const broken = source==='blocked' && !repaired;
        if (broken && fault==='unreadable') throw new Error('read failed');
        return {outcome:'completed',assistantMessage:{content:'preserved'},turn:{
          source:'mobile-replica-proactive',sourceCollaboratorId:source,executionEpoch,deliveryId,
          ruleId:'rule',basisMessages:broken ? null : []}};
      }};
    let host=createMobileCollaboratorReplicaHost(options);
    t.after(()=>host.stop());
    const record=(kind,source)=>JSON.parse(readFileSync(join(folder,'records-v2',kind,source,'1','old.json')));
    await host.start();
    assert.equal(record('deliveries','ready').assistantContent,'preserved');
    await host.runDue();
    assert.deepEqual(calls,['due']);
    for (const delay of [5000,30000,120000]) { clock+=delay; await host.runDue(); }
    assert.equal(record('executions','blocked').state,'uncertain');
    assert.equal(record('executions','blocked').awaitingEvidence,true);
    assert.deepEqual(calls,['due']);
    host.stop(); repaired=true;
    host=createMobileCollaboratorReplicaHost(options); await host.start();
    assert.equal(record('deliveries','blocked').assistantContent,'preserved');
    assert.equal(record('executions','blocked').state,'completed');
    assert.equal(record('executions','blocked').awaitingEvidence,undefined);
    assert.deepEqual(calls,['due']);
  });
}
