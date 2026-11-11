# Contributing

HTMW is an MCP interface to HowTheMarketWorks. Changes should improve access to the
simulator or the reliability of its MCP tools and transports.

Keep trading strategies, autonomous execution, dashboards, backtesting, external
market-data services, and persistent databases outside this repository.

Use Node.js 22 or newer:

```sh
npm ci --ignore-scripts
npm run check
```

Source files live in `src/`, tool implementations in `src/tools/`, and tests in `test/`.
The two entry points share the tool registry in `src/mcp.ts`. Add or change a tool there
so stdio and HTTP stay consistent. Validate inputs before any HTMW request and declare
whether a tool reads data or changes the simulated account.

Run `npm run format` before committing. Use mocked HTMW responses for automated tests.
Never place or cancel orders in CI, publish credentials, log session cookies, or write
application logs to stdout in stdio mode.

For tool changes, update the README and changelog. Document upstream assumptions and
avoid reporting an unknown response as a successful action or an empty portfolio.

Deployment assets live in `Dockerfile`, `compose.yaml`, and `render.yaml`. Keep the
quick start in the README short; put tool details in `docs/tools.md` and hosting details
in `docs/deployment.md`. Never add a real `.env` file or account-specific examples.
