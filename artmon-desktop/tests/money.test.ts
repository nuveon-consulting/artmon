import assert from "node:assert/strict";
import test from "node:test";
import { addMoney, divideMoney, moneyFromUnknown, multiplyMoney, normalizeMoney, subtractMoney } from "../electron/money.js";

test("normalizes AUD decimal strings", () => {
  assert.equal(normalizeMoney("$1,200.50"), "1200.5");
  assert.equal(normalizeMoney("-$10.00"), "-10");
  assert.equal(normalizeMoney("(20.00)"), "-20");
});

test("adds and subtracts without floating point", () => {
  assert.equal(addMoney("0.1", "0.2"), "0.3");
  assert.equal(subtractMoney("100.00", "10.50"), "89.5");
  assert.equal(multiplyMoney("1000", "1.25"), "1250");
  assert.equal(multiplyMoney("10.5", "-0.2"), "-2.1");
  assert.equal(divideMoney("110", "100"), "1.1");
  assert.equal(divideMoney("100", "3", 4), "33.3333");
  assert.equal(divideMoney("2.75", "1.1"), "2.5");
  assert.equal(divideMoney(multiplyMoney("2.5", "110"), "100"), "2.75");
  assert.equal(divideMoney(multiplyMoney("100", "110"), "100"), "110");
});

test("converts JSON numbers at the parse boundary", () => {
  assert.equal(moneyFromUnknown(500), "500");
});
