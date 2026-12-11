# 0015 — Schema-first HTTP API

## Context

The API has three readers: the server, which must reject malformed input before acting on it; the web client, which must call it with the right paths and bodies; and people, who need a contract to read. Hand-written checks, hand-written types and prose docs drift apart. The same problem applies to the JSON the server reads from yt-dlp and ffprobe, which can change shape between versions.

## Decision

- **zod schemas are the contract.** Every request, response, path and query parameter has a schema in the shared code, with descriptions, organised by domain. Each schema's TypeScript type is declared beside it, and both sides use those types. The web app imports them as types only, so its bundle never contains zod; a convention test enforces this. Constants both sides need live in the shared code too.
- **Routes are declared from the schemas,** one router per domain, with Hono's OpenAPI integration. Cross-cutting concerns (request logging, compression, body limits, the error envelope, static serving) live in the app around the routers.
- **Requests are validated before any handler runs.** Any shape error is `invalid_request`. Checks that need domain knowledge keep their own error codes: URLs, names that are empty after sanitising, and path checks (ADR 0010). `docs/design/api.md` lists the codes.
- **Responses are typed, not validated at runtime.** Each handler's response is type-checked against its route's schema at compile time, and tests check the bodies at runtime.
- **Typed client.** The web client is derived from the routes' types, so paths, parameters and bodies are checked at compile time. The route builders therefore keep their inferred types, the one exception to the explicit-type rule (ADR 0002). The client keeps its own interface, which the in-memory mock (ADR 0011) also implements.
- **The contract is published** as an OpenAPI document generated from the routes. The server serves it with a Swagger UI viewer, and a copy is committed in `docs/design/openapi.json` so it can be read without running the server. The document's version is the contract's, not the app's. `docs/design/api.md` covers only what doesn't belong to a single route.
- **External tool output** from yt-dlp and ffprobe is read through lenient schemas: a field of an unexpected type reads as missing instead of failing. Output the app formats itself, and JSON it stores itself, are read without schemas.

## Consequences

- One edit to a schema updates the server's validation, the shared types, the client's compile-time checks and the published document. The committed document must be regenerated after a route or schema change; a test fails until it is.
- The API integration test checks every response from a documented route against its declared schema and fails on an undocumented status. A spec checks the mock client against the same schemas (ADR 0011).
- The Swagger UI page needs internet access in the browser. The rest of the app doesn't.
- Schemas, routes, the client, the mock and `docs/design/api.md` change together.
