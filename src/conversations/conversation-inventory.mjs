import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readConversationLedger } from "./stream-journal.mjs";

// A rebuildable projection, never a second writer. Recovery and checkpoint
// publication already have the ledger, so neither needs to reopen its body.
export function createConversationInventory({ directoryFor, activeFor, project }) {
  const owners = new Map();

  function signature(path) {
    const stat = statSync(path, { bigint: true });
    return [stat.dev, stat.ino, stat.mtimeNs, stat.ctimeNs, stat.size].join("-");
  }

  function row(value) {
    return { summary: project(value), executor: value.executorCollaboratorId };
  }

  function remember(path, value) {
    let cache = owners.get(value.collaboratorId);
    if (!cache) owners.set(value.collaboratorId, cache = new Map());
    try {
      const entry = row(value);
      // Replica execution checks need the turn state, not phone history.
      // A caller requesting the full wire projection still gets its original fields.
      if (entry.summary.activeTurn?.basisMessages?.length) {
        entry.summary.activeTurn = { ...entry.summary.activeTurn, basisMessages: [] };
        entry.omittedBasis = true;
      }
      cache.set(value.conversationId, { version: signature(path), ...entry });
    } catch {
      // A projection failure cannot turn a committed save into a failure.
      cache.delete(value.conversationId);
    }
  }

  function* entries(owner) {
    const directory = directoryFor(owner);
    let names;
    try { names = readdirSync(directory); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      owners.delete(owner);
      return;
    }
    const ids = new Set(names.filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name)).map(name => name.slice(0, -5)));
    const cache = owners.get(owner);
    if (cache) for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    for (const id of ids) yield { id, path: join(directory, id + ".json") };
  }

  function read(owner, id, path) {
    const value = readConversationLedger(path, owner, id);
    remember(path, value);
    return value;
  }

  function* ledgers(owner, strict = false) {
    for (const { id, path } of entries(owner)) {
      try { yield activeFor(owner, id) ?? read(owner, id, path); }
      catch (error) {
        owners.get(owner)?.delete(id);
        if (strict) throw error;
      }
    }
  }

  function rows(owner, { wire = false } = {}) {
    const result = [];
    for (const { id, path } of entries(owner)) {
      try {
        const active = activeFor(owner, id);
        if (active) { result.push(row(active)); continue; }
        const cached = owners.get(owner)?.get(id);
        if (cached && !(wire && cached.omittedBasis) && cached.version === signature(path)) {
          result.push(cached);
        } else {
          result.push(row(read(owner, id, path)));
        }
      } catch {
        // Never serve a stale preview for a damaged or removed ledger.
        owners.get(owner)?.delete(id);
      }
    }
    return result;
  }
  function archivedAt(owner, id, path) {
    const active = activeFor(owner, id);
    if (active) return active.archivedAt;
    const cached = owners.get(owner)?.get(id);
    if (cached && cached.version === signature(path)) return cached.summary.archivedAt;
    return read(owner, id, path).archivedAt;
  }
  return { remember, ledgers, rows, archivedAt };
}
