# ADR-038 — One sessions table for every credential

**Status:** Accepted (owner, 2026-12-03) · **Date:** 2026-12-03 · **Builds on:** [ADR-031](ADR-031-v2-schema.md) (the V2 schema), [ADR-017](ADR-017-mcp-oauth-authorization-server.md) (MCP OAuth), [ADR-024](ADR-024-auth-fails-closed-by-path.md) (auth by path) · **Issue:** [#1783](https://github.com/mrviduus/textstack/issues/1783) (Database phase 2, slices S5–S8)

## Context

Identity uses 8 tables. Each kind of credential has its own table, with its own lifetime and its own revoke:

| Table | What a row is | Rules |
|---|---|---|
| `users` | an account | `credentials_reset_at` (0002): a token issued before it is refused |
| `user_refresh_tokens` | a reader or admin session (`kind` reader \| admin) | rotation in a family; a reused token within 30 s is a replay, later it revokes the family; a family lives 90 days at most |
| `password_reset_tokens` | a reset code | 1 hour; a `used` flag |
| `device_authorizations` | a device-flow login (the browser extension, the MCP stdio `DeviceFlowTokenProvider`) | 600 s; poll every 5 s |
| `oauth_clients` | a registered MCP client (DCR, `tsc_…`; or a client metadata document, CIMD) | the metadata document is cached 24 hours |
| `oauth_authorization_requests` | a pending OAuth authorization | PKCE S256; consent 30 minutes; code 5 minutes; `consumed_at` burns the code |
| `oauth_grants` | an MCP OAuth token pair (`tso_…` 1 hour, `tsr_…` 90 days) | rotation with one-generation reuse detection; one grant per app |
| `mcp_access_keys` | a connect key (`tsk_…`) | no expiry; at most 10 per reader |

The rows of 6 of these tables are the same thing: a credential that a reader gave to a device or an app. Each has a
hash, a lifetime and a revoke. A password reset must cut all of them, so today it is one statement over 6 tables
(`SessionTokenRepository.RedeemPasswordReset`). On 2026-12-03 production held 266 sessions, 1 OAuth client, 1 live
grant and 1 live key, and no reset code, device login or open authorization.

Database phase 2 (#1783) stores each fact once. Its rules: 1:1 → columns in the parent; a small 1:N list that is
always read whole → jsonb in the parent; a 1:N with its own life → its own table. A credential has its own life
(rotation, revoke, last use), so credentials keep one table. They do not need six.

## Decision

`users` and one `sessions` table hold every credential. Short-lived proofs (a reset link, an OAuth request, an
authorization code, a DCR client id) become signed tokens and need no row.

### A. Keys and grants become sessions (slice S5)

- `user_refresh_tokens` becomes `sessions`. `kind` is reader | admin | mcp_key | mcp_oauth.
- New columns: `name`, `client_id`, `client_name`, `redirect_uri`, `resource`, `scopes`, `access_hash`,
  `access_expires_at`, `last_used_at`, `revoked_at`.
- The rows of `mcp_access_keys` and `oauth_grants` are copied with their hashes, so nobody reconnects.
- `mcp_access_keys` and `oauth_grants` drop one deploy later (S6).

### B. The reset link is a signed token (slice S6)

- The link carries a signed token `{uid, iat, exp}` with a lifetime of 1 hour. `iat` is in milliseconds, so a link
  issued in the same second as a reset is told apart from it. It is signed with the existing key and
  a purpose string, so there is no new secret.
- It is used once through the existing `users.credentials_reset_at`: the server accepts it only if
  `credentials_reset_at IS NULL OR credentials_reset_at < iat`, then sets `credentials_reset_at = now()`.
- `password_reset_tokens` drops one deploy later (S7).

### C. OAuth needs no request, code or client rows (slice S7)

- The OAuth authorization request and the code are signed tokens.
- A code is used once through a unique `sessions.origin_code_hash`: the grant that it makes holds its hash.
- A DCR `client_id` is signed and carries the client's name, its redirect URIs and the id of the signing key. A key
  rotation keeps the old key for checks, so a registered client still resolves. A client metadata document (CIMD) is
  cached in memory.
- A device-flow login is a `sessions` row with `status` pending | approved | active | denied, a `device_code_hash`
  and a `user_code` (unique while pending). The routes do not change. (Amended in S7b: `approved` is the state
  between the reader's approval and the device's next poll. The row is a `reader` row with no token until it is
  active. So a password reset and the session sweep delete it, and they need no extra code.)
- `oauth_clients`, `oauth_authorization_requests` and `device_authorizations` drop one deploy later (S8, migration 0032).

After C: 13 tables, of them 2 for identity.

### Rules that stay

- The lock order: `FOR NO KEY UPDATE` on the user for resets and rotations, `FOR SHARE` for sign-ins.
- Every stored secret is a SHA-256 hex hash.
- Rotation and reuse detection, for reader sessions and OAuth grants alike.
- A password reset revokes every kind of credential with one UPDATE on `sessions`, and the stamp
  `credentials_reset_at` refuses the access tokens issued before it. It also refuses a signed OAuth request or code
  issued before it, as the reset expires the open consents today (`SessionTokenRepository.RedeemPasswordReset`,
  `OAuthRepository`).
- One helper compares every `iat` with `credentials_reset_at`, in one unit (milliseconds), with one operator.
- The token formats (`tsk_`, `tso_`, `tsr_`) and every route stay as they are.

## Who must reconnect

Nobody after A and B. After C, a DCR client registered before C no longer resolves: the owner reconnects Claude once.
Production has 1 grant and 1 key.

## Rejected

- **Fully stateless sessions** (signed refresh tokens, no rows): no per-device sign-out, no reuse detection, and a
  password reset could not cut a stolen token before it expires.
- **Sessions as a jsonb array in `users`**: every rotation would rewrite the user row and its lock, and a sign-in
  would wait for the user's other devices.
- **Keep the 8 tables**: the reset statement and the account delete must name every one, and each new kind of
  credential adds a table.

## Consequences

- One revoke path and one place to list a reader's devices and apps.
- Signed tokens move the lifetime checks from rows into code. A signing key rotation that drops the old key makes the
  open reset links, OAuth requests and codes invalid (each lives at most 1 hour), and the DCR clients too (their
  owners reconnect). So a rotation keeps the old key for checks.
- The slices S5–S8 each change the schema once, and a table drops one deploy after the code stops naming it.
