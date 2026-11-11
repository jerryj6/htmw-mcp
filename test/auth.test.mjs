import test from "node:test";
import assert from "node:assert/strict";
import { AuthManager } from "../dist/auth.js";
import { ApiClient } from "../dist/api.js";

const loginHtml =
  '<form action="/login"><input name="UserName"><input name="Password"><input type="hidden" name="csrf" value="token"></form>';
const json = () => new Response('{"ok":true}', { headers: { "content-type": "application/json" } });

function auth() {
  return {
    username: "fake",
    ensureAuthenticated: async () => {},
    getCookieString: async () => "secret=session",
    storeCookies: async () => {},
    refreshSession: async () => {},
  };
}

test("login sends hidden form fields and concurrent callers share one login", async (t) => {
  let posts = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    if (options?.method !== "POST") return new Response(loginHtml);
    posts++;
    assert.equal(options.body.get("csrf"), "token");
    assert.equal(options.body.get("Password"), "fake-password");
    return new Response(null, {
      status: 302,
      headers: {
        location: "/accounting/openpositions",
        "set-cookie": ".ASPXAUTH=fake-session; Path=/; Secure",
      },
    });
  });
  const manager = new AuthManager({ username: "fake", password: "fake-password" });
  await Promise.all([manager.ensureAuthenticated(), manager.ensureAuthenticated()]);
  assert.equal(posts, 1);
  assert.ok((await manager.getCookieString()).includes(".ASPXAUTH="));
});

test("failed login throws and cooldown blocks repeated attempts", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async (_url, options) => new Response(options?.method === "POST" ? "Invalid login" : loginHtml),
  );
  const manager = new AuthManager({ username: "fake", password: "fake" });
  await assert.rejects(manager.ensureAuthenticated(), /login failed/);
  await assert.rejects(manager.ensureAuthenticated(), /10 seconds/);
});

test("credentials are never posted to a foreign login form", async (t) => {
  let posts = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    if (options?.method === "POST") posts++;
    return new Response(loginHtml.replace("/login", "https://evil.example/login"));
  });
  await assert.rejects(
    new AuthManager({ username: "fake", password: "fake" }).ensureAuthenticated(),
    /destination/,
  );
  assert.equal(posts, 0);
});

test("GET refreshes an expired session once and preserves AJAX headers", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.equal(options.headers["X-Requested-With"], "XMLHttpRequest");
    calls++;
    return calls === 1
      ? new Response(null, { status: 302, headers: { location: "/login" } })
      : json();
  });
  const client = new ApiClient(auth());
  assert.deepEqual(
    await client.getJson("/accounting/test", { "X-Requested-With": "XMLHttpRequest" }),
    { ok: true },
  );
  assert.equal(calls, 2);
});

test("an expired write session never replays its POST", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: "/login" } });
  });
  await assert.rejects(
    new ApiClient(auth()).post("/trading/placeorderv2", new URLSearchParams()),
    /Check order status/,
  );
  assert.equal(calls, 1);
});

test("upstream errors throw and foreign redirects never receive cookies", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: "https://evil.example/page" } });
  });
  await assert.rejects(new ApiClient(auth()).get("/accounting/test"), /destination/);
  assert.equal(calls, 1);
});
