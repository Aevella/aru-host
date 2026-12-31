import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EventEmitter } from "node:events";
import {
  createConversationTurnRelay,
  SUPPORTED_CONVERSATION_TURN_PROTOCOLS,
} from "../conversation-turn-relay.mjs";

// Wait for the relay's observable transition, independent of worker scheduling.
async function waitForTransition(check) {
  const deadline = Date.now() + 5000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, "relay did not reach the expected state");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test("multi-megabyte durable turn submission is idempotent and never persists provider secrets", async () => {
  const root = mkdtempSync(join(tmpdir(), "aru-turn-relay-"));
  const statePath = join(root, "state.json");
  const state = { conversationTurns: [] };
  const responses = [];
  let fetchCount = 0;
  let finishStream;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_url, request) => {
    fetchCount += 1;
    assert.equal(request.headers.authorization, "Bearer secret-for-one-request");
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"好"}}]}\n\n'));
        finishStream = () => {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        };
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  };

  try {
    const relay = createConversationTurnRelay({
      dataDir: root,
      state,
      saveState: () => writeFileSync(statePath, JSON.stringify(state)),
      readJSONBody: async (request) => request.body,
      sendJSON: (_response, status, body) => responses.push({ status, body }),
      HttpError: class HttpError extends Error {
        constructor(status, code, message) {
          super(message); this.status = status; this.code = code;
        }
      },
      maximumRequestBytes: 1024 * 1024,
      log: () => {},
    });
    const device = { deviceId: "device-one" };
    const request = {
      method: "POST",
      body: {
        notificationTitle: "Astra",
        clientTurnId: "assistant-one",
        conversationId: "conversation-one",
        protocolId: "openai-compatible",
        request: {
          endpoint: "https://provider.example/v1/chat/completions",
          headers: { authorization: "Bearer secret-for-one-request" },
          bodyBase64: Buffer.from(JSON.stringify({ stream: true, input: "x".repeat(8 * 1024 * 1024) })).toString("base64"),
        },
      },
    };

    await relay.route(request, {}, "/aru/v1/conversation-turns", () => device);
    await relay.route(request, {}, "/aru/v1/conversation-turns", () => device);
    assert.equal(responses[0].status, 202);
    assert.equal(responses[1].body.turnId, responses[0].body.turnId);
    const statusPath = `/aru/v1/conversation-turns/${responses[0].body.turnId}`;
    await waitForTransition(async () => {
      await relay.route({ method: "GET" }, {}, statusPath, () => device);
      return Boolean(responses.at(-1).body.resultBase64);
    });
    assert.equal(responses.at(-1).body.state, "running");
    assert.match(Buffer.from(responses.at(-1).body.resultBase64, "base64").toString(), /好/);
    finishStream();
    await waitForTransition(() => state.conversationTurns[0].state === "succeeded");
    assert.equal(fetchCount, 1);
    assert.equal(state.conversationTurns[0].state, "succeeded");
    assert.equal(state.conversationTurns[0].notificationTitle, "Astra");
    assert.equal(state.conversationTurns[0].notificationPreview, "好");
    assert.equal(readFileSync(statePath, "utf8").includes("secret-for-one-request"), false);

    await relay.route({ method: "GET" }, {}, statusPath, () => device);
    assert.match(Buffer.from(responses.at(-1).body.resultBase64, "base64").toString(), /好/);
    await relay.route(
      { method: "POST" }, {}, `${statusPath}/acknowledge`, () => device);
    await relay.route({ method: "GET" }, {}, statusPath, () => device);
    assert.equal(responses.at(-1).body.resultBase64, undefined);
    assert.ok(responses.at(-1).body.acknowledgedAt);
  } finally {
    globalThis.fetch = previousFetch;
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects malformed provider bodies at the device boundary", async () => {
  const root = mkdtempSync(join(tmpdir(), "aru-turn-relay-invalid-"));
  const state = { conversationTurns: [] };
  class HttpError extends Error {
    constructor(status, code, message) {
      super(message); this.status = status; this.code = code;
    }
  }
  try {
    const relay = createConversationTurnRelay({
      dataDir: root,
      state,
      saveState: () => {},
      readJSONBody: async (request) => request.body,
      sendJSON: () => {},
      HttpError,
      maximumRequestBytes: 1024,
      log: () => {},
    });
    await assert.rejects(
      relay.route({
        method: "POST",
        body: {
          clientTurnId: "assistant-invalid",
          conversationId: "conversation-invalid",
          protocolId: "openai-compatible",
          request: {
            endpoint: "https://provider.example/v1/chat/completions",
            headers: {},
            bodyBase64: "not-base64!",
          },
        },
      }, {}, "/aru/v1/conversation-turns", () => ({ deviceId: "device-one" })),
      (error) => error instanceof HttpError
        && error.status === 400
        && error.code === "conversation_turn.invalid_request");
    assert.equal(state.conversationTurns.length, 0);
    // A JSON body of null must still be a 400, not a TypeError from the rejection log.
    await assert.rejects(
      relay.route({ method: "POST", body: null }, {}, "/aru/v1/conversation-turns",
        () => ({ deviceId: "device-one" })),
      (error) => error instanceof HttpError && error.status === 400);
    assert.equal(state.conversationTurns.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("accepts every advertised provider protocol identity", async () => {
  const root = mkdtempSync(join(tmpdir(), "aru-turn-relay-protocols-"));
  const state = { conversationTurns: [] };
  const responses = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  try {
    const relay = createConversationTurnRelay({
      dataDir: root,
      state,
      saveState: () => {},
      readJSONBody: async (request) => request.body,
      sendJSON: (_response, status, body) => responses.push({ status, body }),
      HttpError: class HttpError extends Error {},
      maximumRequestBytes: 1024,
      log: () => {},
    });
    for (const [index, protocolId] of SUPPORTED_CONVERSATION_TURN_PROTOCOLS.entries()) {
      await relay.route({
        method: "POST",
        body: {
          clientTurnId: `assistant-${index}`,
          conversationId: "conversation-protocols",
          protocolId,
          request: {
            endpoint: "https://provider.example/v1/messages",
            headers: {},
            bodyBase64: Buffer.from('{"stream":true}').toString("base64"),
          },
        },
      }, {}, "/aru/v1/conversation-turns", () => ({ deviceId: "device-one" }));
      assert.equal(responses.at(-1).status, 202);
    }
    assert.deepEqual(
      state.conversationTurns.map((turn) => turn.protocolId),
      SUPPORTED_CONVERSATION_TURN_PROTOCOLS,
    );
  } finally {
    globalThis.fetch = previousFetch;
    rmSync(root, { recursive: true, force: true });
  }
});

test("provider failures retain a bounded redacted diagnostic", async () => {
  const root = mkdtempSync(join(tmpdir(), "aru-turn-relay-provider-failure-"));
  const state = { conversationTurns: [] };
  const responses = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: {
      message: "system messages must be first; key sk-private-token-value-1234567890",
    },
  }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });

  try {
    const relay = createConversationTurnRelay({
      dataDir: root,
      state,
      saveState: () => {},
      readJSONBody: async (request) => request.body,
      sendJSON: (_response, status, body) => responses.push({ status, body }),
      HttpError: class HttpError extends Error {},
      maximumRequestBytes: 1024,
      log: () => {},
    });
    const device = { deviceId: "device-one" };
    await relay.route({
      method: "POST",
      body: {
        clientTurnId: "assistant-failure",
        conversationId: "conversation-failure",
        protocolId: "openai-compatible",
        request: {
          endpoint: "https://provider.example/v1/chat/completions",
          headers: {},
          bodyBase64: Buffer.from('{"stream":true}').toString("base64"),
        },
      },
    }, {}, "/aru/v1/conversation-turns", () => device);
    await waitForTransition(() => state.conversationTurns[0].state === "failed");
    assert.equal(state.conversationTurns[0].state, "failed");
    assert.match(state.conversationTurns[0].failureMessage, /system messages must be first/);
    assert.match(state.conversationTurns[0].failureMessage, /\[redacted\]/);
    assert.doesNotMatch(state.conversationTurns[0].failureMessage, /private-token/);
  } finally {
    globalThis.fetch = previousFetch;
    rmSync(root, { recursive: true, force: true });
  }
});


test("interrupted upload is diagnosed before admission and retry does not duplicate execution", async () => {
  const root = mkdtempSync(join(tmpdir(), "aru-upload-interrupted-"));
  const state = { conversationTurns: [] };
  const logs = [], responses = [];
  let interrupted = true, fetchCount = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCount++; return new Response("data: [DONE]\n\n"); };
  class HttpError extends Error {
    constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  }
  try {
    const relay = createConversationTurnRelay({
      dataDir: root, state, saveState: () => {}, HttpError, maximumRequestBytes: 1024,
      log: (line) => logs.push(line),
      sendJSON: (_res, status, body) => responses.push({ status, body }),
      readJSONBody: async (req) => {
        if (interrupted) {
          req.emit("data", Buffer.from("private-partial-context"));
          throw Object.assign(new Error("aborted"), { code: "ECONNRESET" });
        }
        return { clientTurnId: "turn-one", conversationId: "conversation-one", protocolId: "openai-compatible",
          request: { endpoint: "https://provider.example/v1/chat/completions", headers: {},
            bodyBase64: Buffer.from('{"stream":true}').toString("base64") } };
      },
    });
    const req = Object.assign(new EventEmitter(), { method: "POST" });
    await assert.rejects(relay.route(req, {}, "/aru/v1/conversation-turns", () => ({ deviceId: "device-one" })),
      error => error.code === "conversation_turn.upload_interrupted" && error.status === 400);
    assert.equal(state.conversationTurns.length, 0);
    assert.equal(fetchCount, 0);
    assert.equal(responses.length, 0);
    assert.equal(req.listenerCount("data"), 0);
    assert.match(logs[0], /phase=before_admission receivedBytes=23 elapsedMs=\d+/);
    assert.ok(!logs.join(" ").includes("private-partial-context"));
    interrupted = false;
    await relay.route(req, {}, "/aru/v1/conversation-turns", () => ({ deviceId: "device-one" }));
    await relay.route(req, {}, "/aru/v1/conversation-turns", () => ({ deviceId: "device-one" }));
    await waitForTransition(() => state.conversationTurns[0].state === "succeeded");
    assert.equal(state.conversationTurns.length, 1);
    assert.equal(fetchCount, 1);
    assert.equal(state.conversationTurns[0].state, "succeeded");
  } finally { globalThis.fetch = previousFetch; rmSync(root, { recursive: true, force: true }); }
});
