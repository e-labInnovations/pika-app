import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRegistrationGate, needsRegistration, REGISTER_EVERY_MS } from "../src/lib/push-decide.ts";
import { hasAndroidClient } from "../scripts/google-services.cjs";

const now = Date.parse("2026-12-28T10:00:00Z");

test("registers when never registered or the FCM token changed", () => {
  assert.ok(needsRegistration(null, "t1", now));
  assert.ok(needsRegistration({ pushToken: null, registeredAt: 0 }, "t1", now));
  assert.ok(needsRegistration({ pushToken: "t0", registeredAt: now - 1000 }, "t1", now));
});

test("same token: at most once a day", () => {
  assert.ok(!needsRegistration({ pushToken: "t1", registeredAt: now - 1000 }, "t1", now));
  assert.ok(needsRegistration({ pushToken: "t1", registeredAt: now - REGISTER_EVERY_MS }, "t1", now));
  // Clock moved back: don't trust the old timestamp.
  assert.ok(needsRegistration({ pushToken: "t1", registeredAt: now + 60_000 }, "t1", now));
});

// The tap target check lives in Kotlin (PikaPush.kt); read the pattern from the source so
// this checks what ships. Java and JS agree on this regex subset.
const src = readFileSync(
  new URL("../modules/pika-sms/android/src/main/java/expo/modules/pikasms/PikaPush.kt", import.meta.url),
  "utf8",
);
const m = src.match(/const val PATH_PATTERN = """(.*?)"""/);
assert.ok(m, "PATH_PATTERN not found");
const PATH = new RegExp(m[1]);
const uriFor = (p) => (p && PATH.test(p.trim()) ? "pika://" + p.trim().replace(/^\//, "") : "pika://");

test("in-app paths open inside Pika", () => {
  assert.equal(uriFor("/"), "pika://");
  assert.equal(uriFor("/sms"), "pika://sms");
  assert.equal(uriFor("/transactions/6763a1f0c2"), "pika://transactions/6763a1f0c2");
  assert.equal(uriFor("/analytics/categories?range=week"), "pika://analytics/categories?range=week");
});

test("anything else opens Home", () => {
  assert.equal(uriFor(undefined), "pika://");
  assert.equal(uriFor(""), "pika://");
  assert.equal(uriFor("https://evil.example/x"), "pika://");
  assert.equal(uriFor("//evil.example/x"), "pika://");
  assert.equal(uriFor("sms"), "pika://");
  assert.equal(uriFor("/a b"), "pika://");
  assert.equal(uriFor("/x#frag"), "pika://");
  assert.equal(uriFor("/x\nintent:"), "pika://");
});

// Sign-out vs a registration still in flight (src/lib/push.ts).
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

test("a registration that outlives a sign-out does not store the old session", async () => {
  const gate = createRegistrationGate(false);
  const post = deferred();
  const events = [];
  const reg = gate.run(async (current) => {
    events.push("post");
    await post.promise;
    if (!current()) return false;
    events.push("stored");
    return true;
  });
  const signOut = gate.invalidate(1_000).then(() => events.push("delete"));
  post.resolve();
  assert.equal(await reg, false);
  await signOut;
  // The sign-out waited for the POST, so its DELETE reaches the server after it.
  assert.deepEqual(events, ["post", "delete"]);
});

test("sign-out waits for a stuck registration only up to its timeout", async () => {
  const gate = createRegistrationGate(false);
  gate.run(() => new Promise(() => {}));
  const t0 = Date.now();
  await gate.invalidate(50);
  assert.ok(Date.now() - t0 < 1_000);
});

test("concurrent registrations share one; after a sign-out a new one starts", async () => {
  const gate = createRegistrationGate(false);
  let runs = 0;
  const hang = deferred();
  const fn = async (current) => {
    runs++;
    await hang.promise;
    return current();
  };
  const a = gate.run(fn);
  const b = gate.run(fn);
  assert.equal(a, b);
  await gate.invalidate(10);
  const c = gate.run(fn); // signed in again
  assert.notEqual(c, a);
  hang.resolve();
  assert.equal(await a, false);
  assert.equal(await c, true);
  assert.equal(runs, 2);
  // Errors resolve to the fallback.
  assert.equal(await gate.run(async () => { throw new Error("x"); }), false);
});

test("google-services.json is used only when it has a client for the package", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-"));
  try {
    const file = join(dir, "google-services.json");
    const client = (pkg) => ({ client_info: { android_client_info: { package_name: pkg } } });
    assert.equal(hasAndroidClient(file, "com.elabins.pika"), false); // missing
    writeFileSync(file, "{not json");
    assert.equal(hasAndroidClient(file, "com.elabins.pika"), false);
    writeFileSync(file, JSON.stringify({ client: [client("com.elabins.pika")] }));
    assert.equal(hasAndroidClient(file, "com.elabins.pika"), true);
    assert.equal(hasAndroidClient(file, "com.elabins.pika.dev"), false);
    writeFileSync(file, JSON.stringify({ client: [client("com.elabins.pika"), client("com.elabins.pika.dev")] }));
    assert.equal(hasAndroidClient(file, "com.elabins.pika.dev"), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
