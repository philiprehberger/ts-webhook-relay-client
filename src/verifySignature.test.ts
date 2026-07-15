import { createHmac } from "node:crypto";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { verifySignature } from "../dist/index.js";
import { signBody } from "../dist/index.js";

const SECRET = "whsec_test_round_trip";

test("verifySignature accepts a fresh signature", () => {
  const body = '{"event":"order.created","amount":100}';
  const { header } = signBody(SECRET, body);
  assert.equal(verifySignature(SECRET, body, header), true);
});

test("verifySignature rejects a tampered body", () => {
  const { header } = signBody(SECRET, "original body");
  assert.equal(verifySignature(SECRET, "tampered body", header), false);
});

test("verifySignature rejects a wrong secret", () => {
  const { header } = signBody(SECRET, "body");
  assert.equal(verifySignature("whsec_wrong", "body", header), false);
});

test("verifySignature rejects a stale timestamp", () => {
  const oldTs = Math.floor(Date.now() / 1000) - 1000;
  const { header } = signBody(SECRET, "body", oldTs);
  assert.equal(verifySignature(SECRET, "body", header, 300), false);
});

test("verifySignature rejects malformed headers", () => {
  assert.equal(verifySignature(SECRET, "body", "garbage"), false);
  assert.equal(verifySignature(SECRET, "body", "t=abc,v1=xyz"), false);
  assert.equal(verifySignature(SECRET, "body", "v1=xyz"), false);
  assert.equal(verifySignature(SECRET, "body", null), false);
});

test("signBody header matches independent HMAC", () => {
  const body = '{"x":1}';
  const ts = 1717000000;
  const expected = createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");
  const { signature, header } = signBody(SECRET, body, ts);
  assert.equal(signature, expected);
  assert.equal(header, `t=${ts},v1=${expected}`);
});
