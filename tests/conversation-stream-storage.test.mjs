import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createCollaboratorConversationHost } from "../collaborator-conversations.mjs";

async function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), "stream-ledger-"));
  t.after(() => rmSync(dataDir, {recursive:true, force:true}));
  const queue = [];
  let handler, starts = 0;
  const open = () => createCollaboratorConversationHost({
    dataDir, defer: fn => queue.push(fn), toolCatalog: () => [],
    collaboratorForId: () => ({collaboratorId:"a", driverId:"codex", displayName:"A"}),
    driverForCollaborator: () => ({status: () => "ready", startTurn: async input => {
      handler = input.handler; starts++;
      return {threadId:"thread", turnId:"driver"};
    }}),
    readJSONBody: async req => req.body,
    sendJSON: (res, status, body) => Object.assign(res,{status,body}),
    HttpError: class extends Error {},
  });
  let host = open();
  const base = "/aru/v1/hosted-collaborators/a/conversations";
  const call = async (method, url, body) => {
    const res = {};
    await host.route({method,url,body},res,url.split("?")[0],() => ({deviceId:"phone"}));
    return res.body;
  };
  const {conversationId} = await call("POST",base,{title:"Stream"});
  const path = base + "/" + conversationId;
  const file = join(dataDir,"collaborator-conversations","a",conversationId+".json");
  const seed = JSON.parse(readFileSync(file));
  seed.messages = Array.from({length:512},(_,i)=>({messageId:"m"+i,role:i%2?"assistant":"user",
    content:"x".repeat(2048),status:"completed",createdAt:i,updatedAt:i}));
  writeFileSync(file, JSON.stringify(seed));
  await call("POST",path+"/messages",{text:"go",clientRequestId:"first"});
  await queue.shift()();
  assert.equal(starts,1);
  return {file, get: suffix => call("GET",path+suffix), list: () => call("GET",base),
    delta: delta => handler.onNotification("item/agentMessage/delta",{delta,turnId:"driver"}),
    finish: () => handler.onNotification("turn/completed",{turn:{id:"driver",status:"completed"}}),
    reopen: () => {host=open(); assert.equal(starts,1); assert.equal(queue.length,0);}};
}

test("stream cost and sync visibility are independent of history size", async t => {
  const f = await fixture(t);
  const before = await f.get("/sync");
  const stat = statSync(f.file,{bigint:true});
  const start = performance.now();
  for(let i=0;i<100;i++) f.delta("测");
  console.log("100 chunks ms", Math.round(performance.now()-start),"base bytes",Number(stat.size));
  const after = await f.get("/sync?version="+before.version);
  assert.equal(after.unchanged,false);
  assert.equal((await f.get("/sync?version="+after.version)).unchanged,true);
  assert.equal((await f.list()).conversations[0].lastMessagePreview,"测".repeat(100));
  assert.equal(statSync(f.file,{bigint:true}).mtimeNs,stat.mtimeNs);
  const journal = f.file+".stream";
  assert.ok(statSync(journal).size < 50000);
  const tail = readFileSync(journal);
  f.finish();
  assert.equal(existsSync(journal),false);
  writeFileSync(journal,tail); // crash between replacement and cleanup
  f.reopen();
  const value = await f.get("");
  assert.equal(value.messages.at(-1).content,"测".repeat(100));
  assert.equal(value.activeTurn.state,"completed");
});

test("restart preserves complete chunks once and never executes an interrupted turn again", async t => {
  const f = await fixture(t);
  f.delta("a\n"); f.delta("👩‍💻"); f.delta("e\u0301");
  appendFileSync(f.file+".stream",'{"torn":');
  f.reopen(); f.reopen();
  const value = await f.get("");
  assert.equal(value.activeTurn.state,"interrupted");
  assert.equal(value.messages.at(-1).content,"a\n👩‍💻e\u0301");
  assert.equal(existsSync(f.file+".stream"),false);
});

test("a corrupt complete record cannot be silently incorporated or overwritten", async t => {
  const f = await fixture(t);
  f.delta("saved");
  const checkpoint = readFileSync(f.file);
  const path = f.file + ".stream";
  const record = JSON.parse(readFileSync(path, "utf8"));
  record.sequence++;
  record.payload.turnId = "other";
  appendFileSync(path, JSON.stringify(record) + "\n");
  const tail = readFileSync(path);
  f.reopen();
  await assert.rejects(f.get(""));
  assert.deepEqual(readFileSync(f.file), checkpoint);
  assert.deepEqual(readFileSync(path), tail);
});

test("failed append leaves the last committed text recoverable", async t => {
  const f = await fixture(t);
  f.delta("first");
  const {renameSync, mkdirSync} = await import("node:fs");
  const path = f.file + ".stream";
  renameSync(path, path + ".saved");
  mkdirSync(path);
  assert.throws(() => f.delta("not committed"));
  rmSync(path, {recursive:true});
  renameSync(path + ".saved",path);
  assert.equal((await f.get("")).messages.at(-1).content,"first");
  f.reopen();
  assert.equal((await f.get("")).messages.at(-1).content,"first");
});
