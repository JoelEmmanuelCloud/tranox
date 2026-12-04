import "./setup.js";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { privateKeyToAddress, generatePrivateKey } from "viem/accounts";
import { checkRecipient, DailyCapReached, executePayout, finishPayout, syncSpentToday } from "../src/payout.js";
import { agent } from "../src/wallet.js";

const LIVE_AGENT = "0xB1eF0cEa020B273E1c30370a787B9447DfE14706";
const freelancer = privateKeyToAddress(generatePrivateKey());
const stranger = privateKeyToAddress(generatePrivateKey());

beforeEach(() => {
  process.env.FREELANCER_ALLOWLIST = freelancer;
  syncSpentToday(0);
});

describe("test wallet", () => {
  it("uses a throwaway key, never the live agent wallet", () => {
    assert.notEqual(agent().address, LIVE_AGENT);
  });
});

describe("who can be paid", () => {
  it("refuses an address that is not valid", () => {
    assert.throws(() => checkRecipient("0x1234"), /not a valid address/);
  });

  it("refuses to pay the agent wallet itself", () => {
    process.env.FREELANCER_ALLOWLIST = `${freelancer},${agent().address}`;
    assert.throws(() => checkRecipient(agent().address), /agent wallet/);
  });

  it("refuses everyone while the allowlist is empty", () => {
    process.env.FREELANCER_ALLOWLIST = "";
    assert.throws(() => checkRecipient(freelancer), /FREELANCER_ALLOWLIST is empty/);
  });

  it("refuses a wallet that is not on the allowlist", () => {
    assert.throws(() => checkRecipient(stranger), /not on FREELANCER_ALLOWLIST/);
  });

  it("accepts an allowlisted wallet written in any letter case", () => {
    assert.equal(checkRecipient(freelancer.toLowerCase()), freelancer);
  });

  it("refuses to start when the allowlist holds a bad address", () => {
    process.env.FREELANCER_ALLOWLIST = `${freelancer},0xnope`;
    assert.throws(() => checkRecipient(freelancer), /invalid address/);
  });
});

describe("payout limits, checked before anything is sent", () => {
  const request = (amountUsdt: string, over: Partial<{ currency: string; freelancerWallet: string }> = {}) =>
    executePayout({ id: "p1", freelancerWallet: freelancer, currency: "cNGN", amountUsdt, ...over } as Parameters<typeof executePayout>[0]);

  it("refuses a currency Tranox does not pay out in", async () => {
    await assert.rejects(request("5", { currency: "USDC" }), /Unsupported currency USDC/);
  });

  it("refuses a freelancer who is not on the allowlist", async () => {
    await assert.rejects(request("5", { freelancerWallet: stranger }), /not on FREELANCER_ALLOWLIST/);
  });

  for (const bad of ["0", "-1", "abc", "Infinity"]) {
    it(`refuses the amount ${bad}`, async () => {
      await assert.rejects(request(bad), /positive number/);
    });
  }

  it("refuses less than Textile's 1 USDT minimum", async () => {
    await assert.rejects(request("0.99"), /below Textile's 1 USDT minimum/);
  });

  it("refuses more than the per-payout cap", async () => {
    await assert.rejects(request("100.01"), /exceeds per-payout cap 100/);
  });

  it("holds a payout that would pass the daily cap until 00:00 UTC", async () => {
    syncSpentToday(250);
    const err = await request("60").catch((e: unknown) => e);
    assert.ok(err instanceof DailyCapReached, String(err));
    assert.match(err.message, /Daily cap 300 USDT reached \(250 sent today, this payout needs 60\)/);
    assert.ok(err.retryAfterMs! > 0 && err.retryAfterMs! <= 86_400_000);
  });

  it("refuses a spent-today figure that is negative or unreadable", () => {
    assert.throws(() => syncSpentToday(-1), /non-negative/);
    assert.throws(() => syncSpentToday(Number.NaN), /non-negative/);
  });
});

describe("finishing a payout after a crash", () => {
  it("refuses to send nothing", async () => {
    await assert.rejects(finishPayout({ freelancerWallet: freelancer, currency: "cNGN" }, 0n), /received amount is zero/);
  });

  it("refuses a currency Tranox does not pay out in", async () => {
    await assert.rejects(finishPayout({ freelancerWallet: freelancer, currency: "USDC" as "cNGN" }, 1n), /Unsupported currency/);
  });

  it("refuses a freelancer who is not on the allowlist", async () => {
    await assert.rejects(finishPayout({ freelancerWallet: stranger, currency: "cNGN" }, 1n), /not on FREELANCER_ALLOWLIST/);
  });
});
