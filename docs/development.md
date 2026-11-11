# Development

[Back to README](../README.md)

```sh
npm run check   # formatting, TypeScript build, and mocked regression tests
npm run format  # format source, tests, and documentation
npm run dev     # watch TypeScript files
```

Tests cover tool validation, HTMW parsing and pagination, authentication, order preview
failures, and the stdio and HTTP transports. They use fake credentials and mocked
responses; they never submit real simulator orders. CI runs the checks on Node 22 and 24.

```text
src/
  index.ts       Stdio entry point
  server.ts      HTTP and legacy SSE entry point
  mcp.ts         Shared tool schemas and dispatch
  auth.ts        Login and cookie sessions
  api.ts         Bounded HTMW requests; serialized tool operations
  config.ts      Environment validation
  env.ts         Quiet .env loading
  types.ts       Simulator result types
  tools/         HTMW operations and response parsers
test/            Mocked regression and transport tests
render.yaml      Deployment configuration
```

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the scope and development conventions, and
[CHANGELOG.md](../CHANGELOG.md) for the 2.0 migration notes.
