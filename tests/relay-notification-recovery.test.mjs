import test from "node:test";
import assert from "node:assert/strict";
import { createAPNsPushHost } from "../apns-push.mjs";

function fixture(fetchImpl, sendLiveActivity = async () => {}) {
  const turn = {turnId:"turn", conversationId:"chat", deviceId:"phone", state:"succeeded"};
  const base = {deviceId:"phone", environment:"sandbox", topic:"cn.aelion.aru", createdAt:1, updatedAt:1};
  const registration = {...base,relay:{routeId:"r".repeat(32),wakeToken:"w".repeat(64)}};
  const state = {devices:[{deviceId:"phone"}], conversationTurns:[turn], remotePushRegistrations:[registration],
    liveActivityRegistrations:[{...base,activityId:"live",activityToken:"a".repeat(64),conversationId:"chat",
      collaboratorName:"Example",completionBody:"Done"}]};
  const host = createAPNsPushHost({state, saveState(){}, serverId:"server", relayBaseURL:"https://relay.example.test",
    credentialStore:{availability:()=>({supported:true}),read:()=>({})}, fetchImpl, sendLiveActivity});
  return {host,state,registration,turn};
}
const success = () => Response.json({schema:"aru.wake-relay.receipt.v1",requestId:"turn",accepted:true},{status:202});

test("result starts while the activity is blocked and retries the same request after 504", async () => {
  let release, entered = false;
  const gate = new Promise(resolve => {release=resolve;});
  const calls = [];
  const f = fixture(async (_,init) => {
    calls.push(init.body);
    return calls.length === 1 ? new Response(null,{status:504}) : success();
  }, async ({payload}) => { entered=true; assert.equal(payload.alert,null); await gate; });
  const pending = f.host.deliverTurnNotifications(f.turn);
  await new Promise(resolve => setImmediate(resolve));
  const beforeRelease = calls.length; release();
  await pending;
  assert.ok(entered); assert.equal(beforeRelease,1);
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
  assert.ok(f.registration.lastDeliveredAt);
});

for (const reason of ["revoked","acknowledged","unauthorized","replaced"]) {
  test("no further transport attempt when "+reason, async () => {
    let attempts=0;
    const f=fixture(async () => {
      attempts++;
      if(reason==="revoked") f.state.devices[0].revokedAt=1;
      if(reason==="acknowledged") f.turn.acknowledgedAt=1;
      if(reason==="replaced") f.registration.relay.wakeToken="x".repeat(64);
      return new Response(null,{status:reason==="unauthorized"?401:504});
    });
    await f.host.deliverConversationTurnRelayResult({...f.turn});
    assert.equal(attempts,1);
    assert.equal(f.registration.lastDeliveredAt,null);
    if(reason==="unauthorized") assert.match(f.registration.lastFailure,/401/);
    else assert.equal(f.registration.lastFailure,null);
  });
}
