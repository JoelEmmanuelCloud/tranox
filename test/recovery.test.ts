import "./setup.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RecordModel } from "pocketbase";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { checkFunding } from "../src/funding.js";
import { hasPendingTx, inspectStuck } from "../src/recover.js";
import { scanBlocks } from "../src/spend.js";
import { agent, publicClient } from "../src/wallet.js";

const payout = (fields: Record<string, unknown>) => ({ id: "p1", collectionId: "c", collectionName: "payouts", ...fields }) as RecordModel;

describe("reading the chain in block ranges", () => {
  it("covers every block once, in ranges of 10,000", async () => {
    const ranges: [bigint, bigint][] = [];
    await scanBlocks(100n, 25_099n, async (from, to) => {
      ranges.push([from, to]);
      return [];
    });
    assert.deepEqual(ranges, [[100n, 10_099n], [10_100n, 20_099n], [20_100n, 25_099n]]);
  });

  it("halves the range when the node says it is too big, and skips nothing", async () => {
    const ranges: [bigint, bigint][] = [];
    const items = await scanBlocks(0n, 19_999n, async (from, to) => {
      if (to - from + 1n > 5_000n) throw new Error("query exceeds max results 10000");
      ranges.push([from, to]);
      return [from];
    });
    assert.deepEqual(ranges, [[0n, 4_999n], [5_000n, 9_999n], [10_000n, 14_999n], [15_000n, 19_999n]]);
    assert.deepEqual(items, [0n, 5_000n, 10_000n, 15_000n]);
  });

  it("stops on any other error instead of guessing", async () => {
    await assert.rejects(
      scanBlocks(0n, 100n, async () => {
        throw new Error("connection reset");
      }),
      /connection reset/,
    );
  });

  it("reports progress after each range so a restart can carry on", async () => {
    const seen: bigint[] = [];
    await scanBlocks(0n, 20_000n, async () => [], (_items, to) => seen.push(to));
    assert.deepEqual(seen, [9_999n, 19_999n, 20_000n]);
  });
});

describe("client money must arrive before a milestone is paid", () => {
  it("does not apply the check to a manual test payout", async () => {
    assert.deepEqual(await checkFunding(payout({ source: "manual" })), { kind: "funded" });
  });

  it("refuses a milestone payout with no valid client wallet", async () => {
    const r = await checkFunding(payout({ source: "milestone", client_wallet: "0xnot-a-wallet" }));
    assert.equal(r.kind, "refuse");
  });

  it("refuses a milestone payout whose client wallet is the agent wallet", async () => {
    const r = await checkFunding(payout({ source: "milestone", client_wallet: agent().address.toLowerCase() }));
    assert.deepEqual(r, { kind: "refuse", reason: "client_wallet is the agent wallet; refusing to fund a payout from itself" });
  });
});

describe("recovery after a crash, read from Celo mainnet", () => {
  it("sees no pending transaction for a wallet that never sent one", async () => {
    assert.equal(await hasPendingTx(privateKeyToAddress(generatePrivateKey())), false);
  });

  it("puts a payout back in the queue when nothing was sent before the crash", async () => {
    const latest = await publicClient.getBlockNumber();
    const r = await inspectStuck({
      agentWallet: privateKeyToAddress(generatePrivateKey()),
      freelancerWallet: privateKeyToAddress(generatePrivateKey()),
      currency: "cNGN",
      startedBlock: latest - 500n,
      knownTxs: new Set(),
    });
    assert.deepEqual(r, { kind: "requeue" });
  });
});
