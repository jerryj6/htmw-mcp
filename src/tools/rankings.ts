import type { ApiClient } from "../api.js";
import type { ContestRankings, RankingEntry, Tournament } from "../types.js";
import { PAGE_LIMIT, checkPage, context, dateString, number, rows } from "./shared.js";

export async function discoverTournaments(api: ApiClient): Promise<Tournament[]> {
  const $ = await api.getHtml("/accounting/rankings");
  const tournaments = new Map<string, Tournament>();
  $(
    '#ddlTournaments option, #TournamentID option, select[name*="ournament"] option, [data-tournament-id]',
  ).each((_, el) => {
    const id = $(el).val()?.toString() || $(el).attr("data-tournament-id");
    if (id && /^\d+$/.test(id) && id !== "0")
      tournaments.set(id, {
        TournamentID: id,
        TournamentName:
          $(el).text().trim() || $(el).attr("data-tournament-name") || "Unnamed contest",
        IsActive: !$(el).is(":disabled"),
      });
  });
  const cookie = await api.auth.getCookieString();
  const raw = cookie.match(/__HTMW=([^;]+)/)?.[1];
  const id = raw && decodeURIComponent(raw).match(/TournamentID=(\d+)/i)?.[1];
  if (id && !tournaments.has(id))
    tournaments.set(id, { TournamentID: id, TournamentName: "Current contest", IsActive: true });
  const scriptId = $.html().match(/(?:var\s+)?tournamentID\s*[:=]\s*['"]?(\d+)/i)?.[1];
  if (scriptId && !tournaments.has(scriptId))
    tournaments.set(scriptId, {
      TournamentID: scriptId,
      TournamentName: "Current contest",
      IsActive: true,
    });
  if (!tournaments.size) {
    const trading = await api.getHtml("/trading/equities");
    const { tournamentId } = context(trading);
    if (tournamentId)
      tournaments.set(tournamentId, {
        TournamentID: tournamentId,
        TournamentName: "Current contest",
        IsActive: true,
      });
  }
  return [...tournaments.values()];
}

export async function getRankings(
  api: ApiClient,
  tournamentId?: string,
  rankingType: "Overall" | "Weekly" | "Monthly" = "Overall",
): Promise<ContestRankings> {
  const tournaments = await discoverTournaments(api);
  const id =
    tournamentId ||
    process.env.HTMW_TOURNAMENT_ID ||
    tournaments.find((contest) => contest.IsActive)?.TournamentID;
  if (!id || !/^\d+$/.test(id))
    throw new Error("Provide a tournamentId or set HTMW_TOURNAMENT_ID; no contest was discovered.");
  const all: RankingEntry[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < PAGE_LIMIT; index++) {
    const params = new URLSearchParams({
      pageIndex: String(index),
      pageSize: "100",
      tournamentID: id,
      rankingType,
      date: dateString(new Date()),
    });
    const data = await api.getJson<{
      Html?: string;
      Data?: {
        Rank: number;
        Username: string;
        DisplayName?: string;
        PortfolioValue: number;
        PercentGain: number;
      }[];
      TotalCount?: number;
      TimestampHtml?: string;
      ShowNext?: boolean;
    }>(`/accounting/getrankings?${params}`);
    let page: RankingEntry[];
    if (typeof data.Html === "string") {
      checkPage(data.Html, seen);
      page = parseRankings(data.Html);
    } else if (Array.isArray(data.Data)) {
      checkPage(JSON.stringify(data.Data), seen);
      page = data.Data.map((entry) => ({
        rank: entry.Rank,
        username: entry.DisplayName || entry.Username,
        portfolioValue: entry.PortfolioValue,
        percentGain: entry.PercentGain,
      }));
    } else throw new Error("HTMW returned an unexpected rankings format.");
    all.push(...page);
    if (
      data.ShowNext === false ||
      (data.ShowNext === undefined &&
        (page.length < 100 || (data.TotalCount !== undefined && all.length >= data.TotalCount)))
    ) {
      all.sort((a, b) => a.rank - b.rank);
      const user = all.find(
        (entry) => entry.username.toLowerCase() === api.auth.username.toLowerCase(),
      );
      return {
        contestName:
          tournaments.find((contest) => contest.TournamentID === id)?.TournamentName ||
          "Unknown contest",
        asOf: data.TimestampHtml ? rows(data.TimestampHtml).text().trim() : undefined,
        tournamentId: id,
        rankingType,
        userRank: user?.rank,
        userPercentGain: user?.percentGain,
        topRankings: all.slice(0, 5),
        bottomRankings: all.length > 5 ? all.slice(-5).reverse() : [],
        totalParticipants: data.TotalCount ?? all.length,
      };
    }
  }
  throw new Error("HTMW rankings exceeded the pagination limit.");
}

export function parseRankings(html: string): RankingEntry[] {
  const $ = rows(html);
  const entries: RankingEntry[] = [];
  $("tr").each((_, row) => {
    const cells = $(row).find("td");
    const rank = Number.parseInt($(cells[0]).text(), 10);
    if (cells.length < 6 || !Number.isInteger(rank)) return;
    entries.push({
      rank,
      username: $(cells[2]).text().trim(),
      portfolioValue: number($(cells[3]).text()),
      percentGain: number($(cells[5]).find(".percent").text() || $(cells[5]).text()),
    });
  });
  return entries;
}
