import "./setup.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLease, type LockStore } from "../src/lock.js";

type Row = { id: string; name: string; owner: string; heartbeat_at: string };

function memoryStore(): LockStore & { rows: Map<string, Row> } {
  const rows = new Map<string, Row>();
  let seq = 0;
  return {
    rows,
    async find(name) {
      return [...rows.values()].find((r) => r.name === name) ?? null;
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
    async create(rec) {
      if ([...rows.values()].some((r) => r.name === rec.name)) return null;
      const row = { id: `lock${++seq}`, ...rec };
      rows.set(row.id, row);
      return row;
    },
    async touch(id, heartbeatAt) {
      const row = rows.get(id);
      if (row) row.heartbeat_at = heartbeatAt;
    },
    async remove(id) {
      rows.delete(id);
    },
  };
}

const TTL = 10 * 60_000;

function clock(start = Date.UTC(2026, 11, 4, 12)) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

describe("payout worker lock", () => {
  it("lets only one worker hold the lock at a time", async () => {
    const store = memoryStore();
    const c = clock();
    const a = createLease(store, "payouts", TTL, c.now);
    const b = createLease(store, "payouts", TTL, c.now);
    assert.equal(await a.hold(), true);
    assert.equal(await b.hold(), false);
    c.advance(TTL - 1);
    assert.equal(await b.hold(), false);
    assert.equal(store.rows.size, 1);
  });

  it("keeps the lock while the holder keeps checking in", async () => {
    const store = memoryStore();
    const c = clock();
    const a = createLease(store, "payouts", TTL, c.now);
    const b = createLease(store, "payouts", TTL, c.now);
    assert.equal(await a.hold(), true);
    for (let i = 0; i < 5; i++) {
      c.advance(TTL / 2);
      assert.equal(await a.hold(), true);
      assert.equal(await b.hold(), false);
    }
  });

  it("hands the lock to another worker after the holder goes quiet, and the old holder cannot take it back", async () => {
    const store = memoryStore();
    const c = clock();
    const a = createLease(store, "payouts", TTL, c.now);
    const b = createLease(store, "payouts", TTL, c.now);
    assert.equal(await a.hold(), true);
    c.advance(TTL);
    assert.equal(await b.hold(), true);
    assert.equal(await a.hold(), false);
    assert.equal([...store.rows.values()][0].owner, b.owner);
  });

  it("releases only a lock the worker still owns", async () => {
    const store = memoryStore();
    const c = clock();
    const a = createLease(store, "payouts", TTL, c.now);
    const b = createLease(store, "payouts", TTL, c.now);
    assert.equal(await a.hold(), true);
    c.advance(TTL);
    assert.equal(await b.hold(), true);
    await a.release();
    assert.equal([...store.rows.values()][0]?.owner, b.owner);
    await b.release();
    assert.equal(store.rows.size, 0);
    assert.equal(await a.hold(), true);
  });

  it("treats an unreadable heartbeat as stale", async () => {
    const store = memoryStore();
    const c = clock();
    await store.create({ name: "payouts", owner: "old-host:1:x", heartbeat_at: "not a date" });
    const a = createLease(store, "payouts", TTL, c.now);
    assert.equal(await a.hold(), true);
    assert.equal([...store.rows.values()][0].owner, a.owner);
  });
});
