import * as cheerio from "cheerio";
import { BASE_URL, REQUEST_TIMEOUT_MS } from "./config.js";
import type { AuthManager } from "./auth.js";

export class ApiClient {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(public readonly auth: AuthManager) {}

  // HTMW keeps active-account context in cookies. Serialize whole tool calls.
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  async get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return this.request(path, "GET", undefined, headers, true);
  }

  async post(
    path: string,
    body: URLSearchParams,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    // Never automatically replay a POST: an order may already have been accepted.
    return this.request(path, "POST", body, headers, false);
  }

  async getJson<T>(path: string, headers: Record<string, string> = {}): Promise<T> {
    return (await this.get(path, headers)).json() as Promise<T>;
  }
  async getHtml(path: string): Promise<cheerio.CheerioAPI> {
    return cheerio.load(await (await this.get(path)).text());
  }

  private async request(
    path: string,
    method: "GET" | "POST",
    body: URLSearchParams | undefined,
    headers: Record<string, string>,
    retryAuth: boolean,
  ): Promise<Response> {
    if (!path.startsWith("/") || path.startsWith("//"))
      throw new Error("Invalid HTMW request path.");
    await this.auth.ensureAuthenticated();
    let url = new URL(path, BASE_URL);
    for (let redirects = 0; redirects <= 5; redirects++) {
      const response = await fetch(url, {
        method,
        headers: {
          Accept: "application/json,text/html",
          Cookie: await this.auth.getCookieString(),
          ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          ...headers,
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await this.auth.storeCookies(response);
      const text = await response.text();
      const location = response.headers.get("location");
      const destination = location ? new URL(location, url) : undefined;
      const loginPage = text.includes('name="UserName"') && text.includes('name="Password"');
      if (
        response.status === 401 ||
        destination?.pathname.toLowerCase().includes("login") ||
        loginPage
      ) {
        await this.auth.refreshSession();
        if (retryAuth) return this.request(path, method, body, headers, false);
        throw new Error(
          "HTMW session expired. Check order status before repeating a write request.",
        );
      }
      if (destination && response.status >= 300 && response.status < 400) {
        if (destination.origin !== BASE_URL)
          throw new Error("Unexpected HTMW redirect destination.");
        if (method !== "GET")
          throw new Error("HTMW redirected a write request. Check order status before retrying.");
        url = destination;
        continue;
      }
      if (!response.ok)
        throw new Error(`HTMW returned HTTP ${response.status} for ${url.pathname}.`);
      if ([204, 205].includes(response.status))
        return new Response(null, { status: response.status, headers: response.headers });
      return new Response(text, { status: response.status, headers: response.headers });
    }
    throw new Error("Too many HTMW redirects.");
  }
}
