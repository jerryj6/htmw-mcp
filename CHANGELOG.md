# Changelog

## 2.0.0

Public source release prepared on 2026-11-10 from the focused 2026-10-06 implementation.
Includes local stdio setup, authenticated HTTP, Render deployment, Docker Compose, and
mocked CI checks. Compatible dependency patches clear the advisories reported by
the fresh-install audit.

Restored the repository's original purpose: an MCP server for HowTheMarketWorks.

- Kept portfolio, quote, symbol search, orders, contest rankings, tournaments, and
  transaction history tools.
- Removed autonomous trading, strategy and screener tools, the dashboard, backtesting,
  experiments, and database dependencies. Starting the server performs no trades or scans.
- Unified the stdio and HTTP tool registry, validated arguments, and made tool failures
  explicit. Writes require `confirm: true`.
- Added authenticated stateless Streamable HTTP at `POST /mcp`. Retained legacy SSE at
  `GET /sse` and `GET /mcp`, with a separate MCP server for each connection.
- Kept stdio explicit even when `PORT` is set. Kept stdout reserved for MCP messages.
- Removed cookie logging, account-specific defaults, and automatic POST replay.
- Made pagination failures visible instead of silently returning partial results.
- Added format checks, mocked regression tests, CI, an environment template, and an MIT
  license file. Removed build-time database migrations and install-time scripts.

### Migration from 1.x

Use `npm start` for stdio and `npm run serve` for HTTP. HTTP requires `MCP_AUTH_TOKEN`
(at least 32 characters) and `Authorization: Bearer <token>` on every MCP request.
Cloud hosts must set `HOST=0.0.0.0`.

Existing core tool names remain. `execute_trade` and `cancel_order` now require
`confirm: true`. Supported order types are `market`, `limit`, and `stop`; trailing-stop
orders were advertised by the old README but were not implemented. `HTMW_TOURNAMENT_ID`
sets the rankings default only; an explicit `tournamentId` takes precedence. Orders and
portfolio tools use the account currently selected by HTMW.

Removed tools: `stock_lookup`, `tradingview_screener`, `get_tradingview_screener`,
`get_gap_candidates`, `get_orb_candidates`, `run_trade_bot`, `get_database_stats`,
`get_signals`, and `get_watchlist`. The public repository starts with the focused MCP implementation.

Quote fields absent from HTMW now return `null`. Open orders report their upstream
status without inferred strategy classifications. Transaction amounts are returned as
reported; a fabricated zero commission field has been removed.
