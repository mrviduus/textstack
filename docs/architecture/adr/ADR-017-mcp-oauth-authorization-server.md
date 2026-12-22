# ADR-017 — Our own OAuth authorization server for the MCP endpoint

**Status:** Accepted · **Date:** 2026-09-29 · **Feature:** [mcp.md § Authentication](../../reference/mcp.md#authentication)

**Note (2026-12-03):** [ADR-038](ADR-038-one-sessions-table.md) (Accepted) moves grants and keys into one `sessions` table and makes the authorization request, the code and the DCR client id signed tokens. The flows and routes below stay.

## Context

"Connect TextStack to Claude/ChatGPT" meant creating a connect key (`tsk_…`) and pasting it — as a
header for Claude, inside a URL (`/mcp/k/<key>`) for ChatGPT, whose connectors offer only "No
authentication" or OAuth. Readwise's connector is the bar: paste `https://…/mcp` (or pick it from the
directory), sign in, approve. Both directories require OAuth for user data, and both clients speak the
MCP authorization spec: `401` + `WWW-Authenticate: Bearer resource_metadata=…`, Protected Resource
Metadata (RFC 9728), AS metadata (RFC 8414), authorization code + PKCE S256, public clients registered
by CIMD (preferred) or DCR, `resource` (RFC 8707) → audience, refresh rotation. These client requirements were verified on 2026-09-29 against Readwise's live
endpoints (curl) and the Claude and OpenAI connector docs; the resulting contract is in `mcp.md`.

What already existed: a web login (email/Google/Apple), a device-flow consent page, hashed `tsk_` keys
resolved per request by `McpKeyAuthMiddleware`, and an MCP host that forwarded any bearer and answered
`200` without one (public tools worked anonymously, private ones failed as tool errors — so an OAuth
client would never have started a sign-in).

## Decision

1. **A mini authorization server inside the API**, not OpenIddict or Duende. We need one grant
   (authorization code + PKCE) plus refresh, one client type (public), one scope. Login and sessions
   exist. That is ~400 lines in `OAuthEndpoints.cs` and three tables. OpenIddict (Apache-2.0) would
   bring its own schema and still needs DCR and CIMD written by hand; Duende is commercially licensed
   above $1M revenue and is built for a problem we do not have. Issuer `https://textstack.app`
   (`App:BaseUrl`).
2. **Opaque, hashed tokens, not JWTs.** Access `tso_` (1 h), refresh `tsr_` (90 days, sliding,
   rotated on every use; a reused one matches no row → `invalid_grant`). Our JWT is validated with
   `ValidateAudience = false` and cannot be revoked; the spec requires an audience and the product
   requires instant revocation. The `tsk_` machinery already does "prefix → SHA-256 → row → not
   revoked" in one indexed query; `tso_` adds `expires > now` and `resource = https://textstack.app/mcp`
   to the same query (`OAuth.LiveAccessToken`). Revoking a grant is therefore effective on the next
   request, with no cache.
3. **The bridge does not validate tokens.** The MCP host and the API are one trust domain; the token
   was issued by our AS *for* the MCP resource, and the API enforces that audience. Formally the
   bridge forwards the token it received, which the spec calls token passthrough — the concern there
   is a server replaying a token to a *third party*, which does not happen here. One exception: for a
   `tso_` bearer the host asks `GET /oauth/token-status` and answers an expired/revoked token with
   `401 error="invalid_token"`, because that 401 — not a 200 whose tools fail — is what makes clients
   refresh. It fails open on a transport error, so an API outage is not a sign-in loop.
4. **Login required for all of `/mcp`**, like Readwise. No bearer → `401` + challenge. This removes
   anonymous use of the three catalog tools over MCP; accepted by the owner. `tsk_` keys and the
   `/mcp/k/<key>` URL (rewritten into a bearer *before* the check) keep working unchanged.
5. **CIMD and DCR both.** CIMD is fetched with an SSRF guard (https, default port, a path, every
   resolved address public — checked in the socket connect callback so DNS rebinding cannot swap it —
   no redirects, 5 s, 16 KB) and cached 24 h in `oauth_clients`. DCR rows land in the same table, so
   authorize resolves both with one lookup. Redirect URIs must be https on an allowlisted host
   (`OAuth:AllowedRedirectHosts`: claude.ai, claude.com, chatgpt.com) or loopback on any port (Claude
   Code); the loopback port is ignored when matching (RFC 8252 §7.3).
6. **Account required to authorize** — a guest's approve is `403 account_required`, the same
   sign-up-vs-sign-in distinction `RequireAiAccount` uses. One scope, `library` ("read and write your
   library"), plus `offline_access`; unknown scopes are dropped, not refused.
7. **Pending requests and codes live in a table**, not `IMemoryCache`: a deploy mid-consent would
   otherwise lose the request, and code single-use is a conditional `UPDATE … WHERE consumed_at IS
   NULL` that wins exactly once. Rows older than a day are swept on each authorize.

## Consequences

- Claude (web, desktop, mobile, Code) and ChatGPT can connect by URL alone; directory submission is
  unblocked on the auth side (tool `title` + `readOnlyHint`/`destructiveHint`/`openWorldHint` were
  added at the same time).
- **A `tso_` token reaches the library, never the account** (owner decision). Account-management
  route groups carry `.RejectOAuthTokens()` (`Api/Extensions/OAuthTokenPolicy.cs`) and answer
  `403 insufficient_scope`: `/me/account`, `/me/profile`, `/auth`, `/auth/device`, `/me/mcp/keys`,
  `/me/oauth/grants`, and OAuth approve/deny (a token must not mint a broader credential). It is a
  deny-list on whole groups, so an endpoint added to one of them is covered; a NEW account group must
  add the call. `tsk_` keys are unchanged.
- **One grant per app** (withdrawn, see "Amended 2026-12-22"): approving again for the same (user, client name, redirect host) revokes the
  previous grant in the same save — not matched on client_id, which DCR re-mints per connect.
- **Refresh-token reuse revokes the whole grant** (RFC 9700 §4.14.2): the grant remembers the refresh
  token it rotated away (`previous_refresh_token_hash`); presenting it revokes access and refresh.
  One generation back only — an older token is refused but not treated as reuse.
- nginx must route `/.well-known/oauth-protected-resource[/mcp]` → MCP host and
  `/.well-known/oauth-authorization-server` + `/oauth/` → API; without that they answer the SPA's HTML.
  `deploy.yml` ("Sync nginx config") applies `infra/nginx/textstack.conf` on deploy.

## Amended 2026-12-04 (ADR-038 decision C, #1783 S7a)

Decisions 5 and 7 change. The request, the code and a DCR client are signed tokens; no table stores them.
- The request is a signed token (30 minutes). The code is a signed token (5 minutes) with the request, the user
  and the issue time of the access token that approved. A deploy mid-consent loses nothing: no server state holds
  the request.
- A request keeps no decision: until its deadline the consent page shows it as pending, also after an approve or a
  deny (the Back button). A second approve mints a second code; its grant replaces the first (one grant per app;
  withdrawn, see "Amended 2026-12-22").
- A code is used once through `sessions.origin_code_hash` (unique): the grant it makes holds its hash. A refused
  exchange (a wrong verifier) does not spend the code; PKCE keeps it useless to anyone else.
- A DCR `client_id` carries the client's name and redirect URIs, signed. A CIMD document is cached 24 hours in
  memory, with the same SSRF guard.
- `oauth_clients` and `oauth_authorization_requests` are not used any more; migration 0032 (S8) dropped them.

## Amended 2026-12-22 (#2052)

"One grant per app" is withdrawn. Each connection has its own grant, and a new connection revokes no other one.
- Why: one assistant holds several connections at once. ChatGPT's chats and OpenAI's plugin scanner both connect as
  "ChatGPT" from `chatgpt.com`. The scanner's connection revoked the grant of the chats, and the reader saw "Your
  TextStack connection has expired".
- The cost: "Connected apps" can show one app more than once. The date and time tell the rows apart, and the
  reader disconnects each one. A grant that the reader leaves behind stays valid until it is 90 days unused.
