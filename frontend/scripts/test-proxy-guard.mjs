import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedProxyPath } from "../src/lib/proxy-guard.mjs";

test("allows legitimate API routes", () => {
  assert.equal(isAllowedProxyPath(["profile"]), true);
  assert.equal(isAllowedProxyPath(["food", "create"]), true);
  assert.equal(isAllowedProxyPath(["auth", "ws-token"]), true);
  assert.equal(isAllowedProxyPath(["consultations", "00000000-0000-0000-0000-000000000001", "chat"]), true);
  assert.equal(isAllowedProxyPath(["detect-video"]), true);
});

test("blocks traversal, admin, webhook, and malformed segments", () => {
  assert.equal(isAllowedProxyPath([]), false);
  assert.equal(isAllowedProxyPath(["admin"]), false);
  assert.equal(isAllowedProxyPath(["..", "admin"]), false);
  assert.equal(isAllowedProxyPath(["food", "..", "admin"]), false);
  assert.equal(isAllowedProxyPath(["auth", "webhook", "supabase"]), false);
  assert.equal(isAllowedProxyPath(["food", "a\\b"]), false);
  assert.equal(isAllowedProxyPath(["food", ""]), false);
});
