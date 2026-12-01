import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isAllowedProxyPath,
  isPublicProxyPath,
  readBoundedBody,
  shouldUseSecureCookie,
} from "../src/lib/proxy-guard.mjs";

test("allows legitimate API routes", () => {
  assert.equal(isAllowedProxyPath(["profile"]), true);
  assert.equal(isAllowedProxyPath(["food", "create"]), true);
  assert.equal(isAllowedProxyPath(["auth", "ws-token"]), true);
  assert.equal(isAllowedProxyPath(["consultations", "00000000-0000-0000-0000-000000000001", "chat"]), true);
  assert.equal(isAllowedProxyPath(["detect-video"]), true);
});

test("blocks traversal, admin, webhook, auth credential routes, and malformed segments", () => {
  assert.equal(isAllowedProxyPath([]), false);
  assert.equal(isAllowedProxyPath(["admin"]), false);
  assert.equal(isAllowedProxyPath(["..", "admin"]), false);
  assert.equal(isAllowedProxyPath(["food", "..", "admin"]), false);
  assert.equal(isAllowedProxyPath(["auth", "webhook", "supabase"]), false);
  assert.equal(isAllowedProxyPath(["auth", "login"]), false);
  assert.equal(isAllowedProxyPath(["auth", "register"]), false);
  assert.equal(isAllowedProxyPath(["food", "a\\b"]), false);
  assert.equal(isAllowedProxyPath(["food", ""]), false);
});

test("marks only health and ready as public proxy paths", () => {
  assert.equal(isPublicProxyPath(["health"]), true);
  assert.equal(isPublicProxyPath(["ready"]), true);
  assert.equal(isPublicProxyPath(["food", "create"]), false);
  assert.equal(isPublicProxyPath(["detect-video"]), false);
  assert.equal(isPublicProxyPath(["auth", "ws-token"]), false);
});

test("readBoundedBody returns exact bytes within cap and aborts oversized streams", async () => {
  const smallStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5]));
      controller.close();
    },
  });
  const okBuf = await readBoundedBody(smallStream, 5);
  assert.ok(okBuf instanceof ArrayBuffer);
  assert.deepEqual(Array.from(new Uint8Array(okBuf)), [1, 2, 3, 4, 5]);

  let pulled = 0;
  const largeStream = new ReadableStream({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(4));
      if (pulled >= 10) controller.close();
    },
  });
  const rejected = await readBoundedBody(largeStream, 6);
  assert.equal(rejected, null);
  assert.ok(pulled <= 2, `Expected early abort, pulled ${pulled} chunks`);
});

test("shouldUseSecureCookie honors COOKIE_SECURE override and forwarded protocol", () => {
  const httpReq = new Request("http://127.0.0.1:3000/api/auth/login");
  const httpsReq = new Request("https://jimamet.example.com/api/auth/login");
  const behindHttpsNginx = new Request("http://127.0.0.1:3000/api/auth/login", {
    headers: { "x-forwarded-proto": "https, http" },
  });
  const behindHttpNginx = new Request("http://127.0.0.1:3000/api/auth/login", {
    headers: { "x-forwarded-proto": "http" },
  });

  assert.equal(shouldUseSecureCookie(httpReq, { NODE_ENV: "production", COOKIE_SECURE: "true" }), true);
  assert.equal(shouldUseSecureCookie(httpsReq, { NODE_ENV: "production", COOKIE_SECURE: "false" }), false);
  assert.equal(shouldUseSecureCookie(behindHttpsNginx, { NODE_ENV: "production" }), true);
  assert.equal(shouldUseSecureCookie(behindHttpNginx, { NODE_ENV: "production" }), false);
  assert.equal(shouldUseSecureCookie(httpsReq, { NODE_ENV: "development" }), true);
  assert.equal(shouldUseSecureCookie(httpReq, { NODE_ENV: "production" }), false);
  assert.equal(shouldUseSecureCookie(undefined, { NODE_ENV: "production" }), true);
  assert.equal(shouldUseSecureCookie(undefined, { NODE_ENV: "development" }), false);
});

test("Web and Mobile food-labels dictionaries remain identical", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const webLabels = path.resolve(here, "../src/lib/food-labels.ts");
  const mobileLabels = path.resolve(here, "../../mobile/lib/food-labels.ts");
  if (fs.existsSync(mobileLabels)) {
    assert.equal(
      fs.readFileSync(webLabels, "utf8").replace(/\r\n/g, "\n"),
      fs.readFileSync(mobileLabels, "utf8").replace(/\r\n/g, "\n")
    );
  }
});
