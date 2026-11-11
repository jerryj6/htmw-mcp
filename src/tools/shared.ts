import * as cheerio from "cheerio";

export const PAGE_LIMIT = 100;
export const AJAX_HEADERS = { "X-Requested-With": "XMLHttpRequest" };

export function number(text: string): number {
  const cleaned = text.replace(/[$,%\s]/g, "");
  const value = Number.parseFloat(cleaned.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0] || "");
  if (!Number.isFinite(value)) throw new Error("HTMW returned an unrecognized numeric value.");
  return cleaned.includes("(") && !text.includes("%") ? -Math.abs(value) : value;
}

export function dateString(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
}

export function context($: cheerio.CheerioAPI): {
  accountId: string;
  tournamentId?: string;
  token?: string;
} {
  const html = $.html();
  const accountId =
    $(".summary").attr("data-accountid") ||
    $('input[name="AccountID"]').val()?.toString() ||
    $("#hidAccountID").val()?.toString() ||
    html.match(/(?:var\s+accountID\s*=|AccountID\s*:)\s*['"]?(\d+)/i)?.[1];
  const tournamentId = [
    $("#ddlTournaments").val()?.toString(),
    $('input[name="TournamentID"]').val()?.toString(),
    $("#hidTournamentID").val()?.toString(),
    html.match(/(?:var\s+tournamentID\s*=|TournamentID\s*:)\s*['"]?(\d+)/i)?.[1],
  ].find((id) => id && id !== "0");
  if (!accountId || accountId === "0")
    throw new Error("HTMW account context was not found on the page.");
  return {
    accountId,
    tournamentId,
    token: $('input[name="__RequestVerificationToken"]').val()?.toString(),
  };
}

export async function pageHtml(response: Response): Promise<{ html: string; total?: number }> {
  const data = (await response.json()) as {
    Html?: unknown;
    TotalCount?: unknown;
    Total?: unknown;
    Success?: boolean;
    ErrorMessage?: string;
  };
  if (data.Success === false)
    throw new Error(data.ErrorMessage || "HTMW rejected the data request.");
  if (typeof data.Html !== "string") throw new Error("HTMW returned an unexpected page format.");
  return {
    html: data.Html,
    total:
      typeof data.TotalCount === "number"
        ? data.TotalCount
        : typeof data.Total === "number"
          ? data.Total
          : undefined,
  };
}

export function rows(html: string): cheerio.CheerioAPI {
  return cheerio.load(`<table><tbody>${html}</tbody></table>`);
}

export function checkPage(html: string, seen: Set<string>): void {
  if (html && seen.has(html))
    throw new Error("HTMW repeated a page; refusing to return incomplete results.");
  if (html) seen.add(html);
}
