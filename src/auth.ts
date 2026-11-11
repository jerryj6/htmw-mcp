import { CookieJar } from "tough-cookie";
import * as cheerio from "cheerio";
import { BASE_URL, REQUEST_TIMEOUT_MS } from "./config.js";
import type { Config } from "./types.js";

export class AuthManager {
  private cookieJar = new CookieJar();
  private authenticated = false;
  private pendingLogin?: Promise<void>;
  private lastFailure = 0;

  constructor(private readonly config: Config) {}

  get username(): string {
    return this.config.username;
  }

  async getCookieString(): Promise<string> {
    return this.cookieJar.getCookieString(BASE_URL);
  }

  async storeCookies(response: Response): Promise<void> {
    for (const cookie of response.headers.getSetCookie())
      await this.cookieJar.setCookie(cookie, BASE_URL);
  }

  async ensureAuthenticated(): Promise<void> {
    if (this.authenticated) return;
    if (this.pendingLogin) return this.pendingLogin;
    if (Date.now() - this.lastFailure < 10_000)
      throw new Error("HTMW login failed recently. Wait 10 seconds before retrying.");
    this.pendingLogin = this.login();
    try {
      await this.pendingLogin;
    } finally {
      this.pendingLogin = undefined;
    }
  }

  async refreshSession(): Promise<void> {
    this.authenticated = false;
    await this.ensureAuthenticated();
  }

  private async login(): Promise<void> {
    try {
      this.cookieJar = new CookieJar();
      const page = await fetch(`${BASE_URL}/login`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!page.ok) throw new Error(`HTMW login page returned HTTP ${page.status}.`);
      await this.storeCookies(page);
      const $ = cheerio.load(await page.text());
      const form = $('input[name="Password"]').closest("form");
      if (!form.length) throw new Error("HTMW login form was not found.");
      const action = new URL(form.attr("action") || "/login", BASE_URL);
      if (action.origin !== BASE_URL) throw new Error("Unexpected HTMW login destination.");
      const body = new URLSearchParams({
        UserName: this.config.username,
        Password: this.config.password,
        RememberMe: "false",
        Regto: "",
      });
      form.find('input[type="hidden"]').each((_, input) => {
        const name = $(input).attr("name");
        if (name && !body.has(name)) body.set(name, $(input).val()?.toString() || "");
      });
      const response = await fetch(action, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: await this.getCookieString(),
          Origin: BASE_URL,
          Referer: `${BASE_URL}/login`,
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await this.storeCookies(response);
      await response.text();
      const cookies = await this.cookieJar.getCookies(BASE_URL);
      const location = response.headers.get("location");
      const redirectedToLogin =
        location && new URL(location, BASE_URL).pathname.toLowerCase().includes("login");
      this.authenticated =
        response.status < 400 &&
        !redirectedToLogin &&
        cookies.some((cookie) => [".ASPXAUTH", "HTMWLOG", "__HTMW"].includes(cookie.key));
      if (!this.authenticated) throw new Error("HTMW login failed. Check your credentials.");
    } catch (error) {
      this.lastFailure = Date.now();
      this.authenticated = false;
      throw error;
    }
  }
}
