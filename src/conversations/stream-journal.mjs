import { closeSync, existsSync, fsyncSync, fstatSync, ftruncateSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

// Only the currently streaming body is incremental. Every other transition
// checkpoints the complete v1 ledger, including its monotonic event cursor.
function applyChunk(value, assistant, event) {
  assistant.content += event.payload.delta;
  assistant.updatedAt = event.at;
  value.events.push(event);
  value.nextSequence++;
  value.revision++;
  value.updatedAt = event.at;
}

export function appendStreamChunk(path, value, assistant, delta, at) {
  const event = {sequence:value.nextSequence, kind:"assistant.delta", at,
    payload:{turnId:value.activeTurn.turnId, messageId:assistant.messageId, delta}};
  const fd = openSync(path + ".stream", "a", 0o600);
  try {
    const size = fstatSync(fd).size;
    try {
      writeFileSync(fd, JSON.stringify(event) + "\n");
      fsyncSync(fd);
      if (size === 0) syncDirectory(path);
    } catch (error) {
      ftruncateSync(fd, size);
      throw error;
    }
  } finally { closeSync(fd); }
  applyChunk(value, assistant, event);
}

export function readConversationLedger(path, owner, id) {
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (value.collaboratorId !== owner || value.conversationId !== id) throw new Error("Conversation identity mismatch");
  const tail = path + ".stream";
  if (!existsSync(tail)) return value;
  const lines = readFileSync(tail, "utf8").split("\n");
  // The newline commits a record. Only a torn final write may lack it.
  lines.pop();
  const turn = value.activeTurn;
  const assistant = value.messages.find(item => item.messageId === turn?.assistantMessageId);
  const checkpoint = value.nextSequence;
  for (const line of lines) {
    const event = JSON.parse(line);
    if (!Number.isSafeInteger(event.sequence)) throw new Error("Invalid stream cursor");
    if (event.sequence < checkpoint) continue;
    if (event.sequence !== value.nextSequence || event.kind !== "assistant.delta" ||
        turn?.state !== "streaming" || !assistant || event.payload?.turnId !== turn.turnId ||
        event.payload.messageId !== assistant.messageId || typeof event.payload.delta !== "string" ||
        !Number.isFinite(event.at)) throw new Error("Stream does not match conversation checkpoint");
    applyChunk(value, assistant, event);
  }
  return value;
}

function syncDirectory(path) {
  if (process.platform === "win32") return;
  const fd = openSync(dirname(path), "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function checkpointConversation(path, value) {
  const temporary = path + "." + randomUUID() + ".tmp";
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(temporary, path);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* Preserve the original write error. */ }
    throw error;
  }
  // Never retire the only recoverable tail before the rename is durable.
  if (!existsSync(path + ".stream")) return;
  syncDirectory(path);
  try { unlinkSync(path + ".stream"); }
  catch (error) {
    // A committed checkpoint supersedes any retained prefix. A later save retries cleanup.
    if (error.code !== "ENOENT") console.error("Host stream cleanup deferred", error.code);
  }
}
