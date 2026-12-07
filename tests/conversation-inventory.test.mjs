import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCollaboratorConversationHost } from "../src/conversations/collaborator-conversations.mjs";

function fixture(t) {
  const dataDir = fs.mkdtempSync(join(tmpdir(), "inventory-"));
  t.after(() => fs.rmSync(dataDir, {recursive:true, force:true}));
  const folder = join(dataDir, "collaborator-conversations", "a");
  fs.mkdirSync(folder,{recursive:true});
  const path = id => join(folder, id + ".json");
  const seed = (id, at, archivedAt = null) => {
    const value = {schema:"aru.selfhost.collaborator-conversation.v1",collaboratorId:"a",conversationId:id,
      title:id,revision:1,createdAt:1,updatedAt:at,archivedAt,events:[],nextSequence:1,approvals:[],
      activeTurn:null,messages:[{messageId:"m",role:"user",content:"x".repeat(256*1024),status:"completed"}]};
    fs.writeFileSync(path(id),JSON.stringify(value));
  };
  const host = () => createCollaboratorConversationHost({dataDir, defer:()=>{},
    collaboratorForId:()=>({collaboratorId:"a",driverId:"codex",displayName:"Test"}),
    driverForCollaborator:()=>({status:()=>"ready"}), toolCatalog:()=>[],
    readJSONBody:async req=>req.body, sendJSON:(res,status,body)=>Object.assign(res,{body}),HttpError:class extends Error { constructor(status, code, message) { super(message); this.code = code; this.status = status; } }});
  const reads=[];
  const original=fs.readFileSync;
  fs.readFileSync=(file,...args)=>{
    if(typeof file==="string" && file.startsWith(folder+"/") && file.endsWith(".json")) reads.push(file);
    return original(file,...args);
  };
  syncBuiltinESMExports();
  t.after(()=>{ fs.readFileSync=original; syncBuiltinESMExports(); });
  return {path,seed,host,reads};
}

test("listing reuses startup projections and latest opens only the selected live ledger", t=>{
  const {seed,host,reads,path}=fixture(t);
  for(let n=0;n<40;n++) seed("c"+n,n+1);
  seed("archived",100,101);
  const h=host();
  reads.length=0;
  const start=performance.now();
  for(let n=0;n<10;n++){
    const rows=h.inventory("a").conversations;
    assert.equal(rows.length,41);
    assert.equal(rows[1].conversationId,"c39");
    assert.equal(rows[1].lastMessagePreview.length,180);
    assert.equal(rows[1].messages,undefined);
    rows[1].title="mutated by consumer";
  }
  console.log("10 inventories ms",Math.round(performance.now()-start),"ledger reads",reads.length);
  assert.equal(reads.length,0);
  assert.equal(h.inventory("a").conversations[1].title,"c39");
  const result=h.runProactive({collaboratorId:"a",driverId:"codex"},{ruleId:"r",seed:"hello"});
  assert.equal(result.conversationId,"c39");
  assert.deepEqual(reads,[path("c39")]);
  assert.ok(h.hasActiveTurns("a"));
  assert.equal(h.inventory("a").conversations[0].activeTurn.state,"queued");
  assert.equal(reads.length,1);
});

test("replacement, corruption, repair and removal only invalidate the affected row", t=>{
  const {seed,host,reads,path}=fixture(t);
  seed("one",1); seed("two",2);
  const h=host();
  reads.length=0;
  seed("one",9);
  assert.equal(h.inventory("a").conversations[0].updatedAt,9);
  assert.deepEqual(reads,[path("one")]);
  fs.writeFileSync(path("one"),"{broken");
  assert.deepEqual(h.inventory("a").conversations.map(v=>v.title),["two"]);
  seed("one",12);
  assert.equal(h.inventory("a").conversations[0].updatedAt,12);
  fs.rmSync(path("one"));
  assert.deepEqual(h.inventory("a").conversations.map(v=>v.title),["two"]);
  assert.ok(!reads.includes(path("two")));
});

test("rename and archive publish fresh metadata without reopening the ledger for inventory", async t=>{
  const {seed,host,reads}=fixture(t);
  seed("one",1);
  const h=host();
  const url="/aru/v1/hosted-collaborators/a/conversations/one";
  for(const [method,expectedRevision] of [["PUT",1],["DELETE",2]]) {
    await h.route({method,url,body:{title:"edited",expectedRevision}}, {}, url, ()=>({deviceId:"phone"}));
    reads.length=0;
    const row=h.inventory("a").conversations[0];
    assert.equal(row.title,"edited");
    assert.equal(row.revision,expectedRevision+1);
    assert.equal(Boolean(row.archivedAt),method==="DELETE");
    assert.equal(reads.length,0);
  }
});

test("a same-name replacement from another owner never leaks its preview", async t=>{
  const {seed,host,path}=fixture(t);
  seed("one",1);
  const h=host();
  const value=JSON.parse(fs.readFileSync(path("one")));
  value.collaboratorId="another";
  fs.writeFileSync(path("swap"),JSON.stringify(value));
  fs.renameSync(path("swap"),path("one"));
  assert.deepEqual(h.inventory("a").conversations,[]);
  const url="/aru/v1/hosted-collaborators/a/conversations/one";
  await assert.rejects(h.route({method:"GET",url},{},url,()=>({deviceId:"phone"})));
  assert.equal(JSON.parse(fs.readFileSync(path("one"))).collaboratorId,"another");
});

test("attachment traffic uses the indexed owner and checks again after a slow upload", async t => {
  const { seed, host, reads } = fixture(t);
  seed("chat", 1);
  const h = host();
  const root = "/aru/v1/hosted-collaborators/a/conversations/chat";
  const call = async (method, suffix, body, stream = {}) => {
    const res = {};
    const url = root + suffix;
    await h.route(Object.assign(stream, { method, url, body, headers: {} }), res, url, () => ({deviceId:"phone"}));
    return res.body;
  };
  const bytes = Buffer.alloc(262144, 42);
  const { createHash } = await import("node:crypto");
  reads.length = 0;
  const item = await call("POST", "/attachments", { clientUploadId:"draft", filename:"data.bin",
    mimeType:"application/octet-stream", kind:"file", byteCount:bytes.length,
    sha256:createHash("sha256").update(bytes).digest("hex") });
  const base = "/attachments/" + item.attachmentId;
  for (let i = 0; i < 10; i++) await call("GET", base + "/upload");
  assert.equal(reads.length, 0);
  const stream = (async function* () {
    await call("DELETE", "", { expectedRevision: 1 });
    yield bytes;
  })();
  await assert.rejects(call("PUT", base + "/chunks/0", null, stream), /archived/);
  assert.deepEqual((await call("GET", base + "/upload")).upload.received, []);
});
