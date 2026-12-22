import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The privacy filter lives in Kotlin (UpiNotificationListener.kt); read its patterns
// from the source so this checks what ships. Java and JS agree on this regex subset.
const src = readFileSync(
  new URL("../modules/pika-sms/android/src/main/java/expo/modules/pikasms/UpiNotificationListener.kt", import.meta.url),
  "utf8",
);
const pattern = (name) => {
  const m = src.match(new RegExp(`const val ${name} = """(.*?)"""`));
  assert.ok(m, `${name} not found`);
  return new RegExp(m[1], "i");
};
const AMOUNT = pattern("AMOUNT_PATTERN");
const RECEIVE = pattern("RECEIVE_PATTERN");
const forwarded = (title, text) => {
  const body = [title, text].filter(Boolean).join("\n");
  return AMOUNT.test(body) && RECEIVE.test(body);
};

test("money received notifications are forwarded", () => {
  assert.ok(forwarded("₹500 received from Rony", "Money added to your bank account"));
  assert.ok(forwarded("Rony K", "Rony K paid you ₹1,250.00"));
  assert.ok(forwarded("Payment received", "Received ₹1,250.00 from RONY K"));
  assert.ok(forwarded("PhonePe", "You received Rs.50 from Ashar"));
  assert.ok(forwarded("Money received", "Rs 2,000 credited to your account XX7497"));
  assert.ok(forwarded("Ashar", "You got ₹300 from Ashar"));
  assert.ok(forwarded("INR 75.5 received", null));
});

test("everything else stays on the phone", () => {
  assert.ok(!forwarded("Payment successful", "You paid ₹500 to Zomato"));
  assert.ok(!forwarded("Rony requested ₹200", "Tap to pay"));
  assert.ok(!forwarded("Rony", "hey, did you get the tickets?"));
  assert.ok(!forwarded("Received a message", "Rony sent you a message"));
  assert.ok(!forwarded("Bill due", "Your electricity bill of ₹1,200 is due tomorrow"));
  assert.ok(!forwarded("Offer", "Pay bills and earn rewards"));
  // A word that merely contains "rs" / "inr" is not a currency.
  assert.ok(!forwarded("Offers received", "Hours 24 open, winners 3"));
});

test("listener watches only Google Pay and PhonePe", () => {
  assert.match(src, /"com\.google\.android\.apps\.nbu\.paisa\.user" to "GPAY"/);
  assert.match(src, /"com\.phonepe\.app" to "PHONEPE"/);
  assert.equal((src.match(/" to "/g) ?? []).length, 2);
});
