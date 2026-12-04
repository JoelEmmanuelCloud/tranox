import "./setup.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { approvalMessage, verifyApproval, type ApprovalTarget } from "../src/approval.js";

const client = privateKeyToAccount(generatePrivateKey());
const someoneElse = privateKeyToAccount(generatePrivateKey());
const now = Date.UTC(2026, 11, 4, 12, 0, 0);
const target: ApprovalTarget = { milestoneId: "m1", jobId: "j1", amountUsdt: 5, clientWallet: client.address };
const iso = (ms: number) => new Date(ms).toISOString();

async function signed(by = client, t = target, issuedAt = iso(now)) {
  return { issuedAt, signature: await by.signMessage({ message: approvalMessage(t, issuedAt) }) };
}

describe("client approval of a milestone", () => {
  it("accepts a fresh signature from the client wallet on the job", async () => {
    const s = await signed();
    assert.equal(await verifyApproval(target, s.issuedAt, s.signature, now), null);
  });

  it("accepts the client wallet stored in lower case", async () => {
    const s = await signed();
    assert.equal(await verifyApproval({ ...target, clientWallet: client.address.toLowerCase() }, s.issuedAt, s.signature, now), null);
  });

  it("refuses a signature from any other wallet", async () => {
    const s = await signed(someoneElse);
    assert.equal(await verifyApproval(target, s.issuedAt, s.signature, now), "The signature is not from the client wallet on this job");
  });

  for (const [label, changed] of [
    ["amount", { amountUsdt: 6 }],
    ["milestone", { milestoneId: "m2" }],
    ["job", { jobId: "j2" }],
  ] as const) {
    it(`refuses a signature reused for a different ${label}`, async () => {
      const s = await signed();
      assert.equal(await verifyApproval({ ...target, ...changed }, s.issuedAt, s.signature, now), "The signature is not from the client wallet on this job");
    });
  }

  it("accepts an approval up to 10 minutes old", async () => {
    const s = await signed(client, target, iso(now - 9 * 60_000));
    assert.equal(await verifyApproval(target, s.issuedAt, s.signature, now), null);
  });

  it("refuses an approval older than 10 minutes", async () => {
    const s = await signed(client, target, iso(now - 10 * 60_000 - 1000));
    assert.equal(await verifyApproval(target, s.issuedAt, s.signature, now), "This approval has expired; sign again");
  });

  it("refuses an approval dated more than 2 minutes ahead", async () => {
    const s = await signed(client, target, iso(now + 2 * 60_000 + 1000));
    assert.equal(await verifyApproval(target, s.issuedAt, s.signature, now), "This approval has expired; sign again");
  });

  for (const issuedAt of [undefined, 1733313600000, "4 Dec 2026", "2026-12-04 12:00:00"]) {
    it(`refuses the issue time ${JSON.stringify(issuedAt)}`, async () => {
      const s = await signed();
      assert.equal(await verifyApproval(target, issuedAt, s.signature, now), "Missing or unreadable issue time");
    });
  }

  for (const signature of [undefined, "", "0x1234", "not hex at all", `0x${"ab".repeat(3000)}`]) {
    it(`refuses the signature ${JSON.stringify(signature)?.slice(0, 20)}`, async () => {
      assert.equal(await verifyApproval(target, iso(now), signature, now), "Missing or unreadable signature");
    });
  }

  it("refuses when the job has no client wallet", async () => {
    const s = await signed();
    assert.equal(await verifyApproval({ ...target, clientWallet: "" }, s.issuedAt, s.signature, now), "This job has no client wallet");
  });
});
