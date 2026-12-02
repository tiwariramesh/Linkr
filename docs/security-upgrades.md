# Security upgrades

Planned hardening for Linkr after 1.0.0, from a code audit on 1 December 2026. The audit was a manual review against the categories that tools such as [Trishul](https://github.com/Armur-Ai/Trishul) check (authorization, injection, SSRF, secrets, dependencies, rate limits, LLM use), plus `npm audit`. It was not a penetration test, and the browser extension was not reviewed in depth.

To report a vulnerability, follow [SECURITY.md](../SECURITY.md) instead of opening an issue.

## Already in place

- **Access control:** every route loads its item, folder or highlight through one helper that checks the caller's role in that space.
- **Server-side fetches (SSRF):** saved links, images, PDFs and transcripts go through `safe-fetch`, which refuses private and local addresses on every connection and redirect, with size and time limits.
- **Uploaded files:** served with `nosniff`. SVG, HTML and text run under a sandboxing CSP; other types download.
- **Rendered HTML:** reader copies, Word and Markdown files and AI answers are cleaned with DOMPurify. Mermaid runs with `securityLevel: 'strict'`; KaTeX doesn't trust input.
- **Search:** FTS5 queries quote every term.
- **Cross-site requests:** requests from other origins are refused. Session cookies are HttpOnly and SameSite=Lax, and Secure over https.
- **Secrets:**
  - AI keys use AES-256-GCM with a random IV.
  - Extension tokens are 256-bit random values, stored hashed.
  - Public folder links use 144-bit random tokens.
  - Changing a password signs out other devices.
- **Google sign-in:** it never attaches to an existing account with an unverified email (Better Auth's `requireLocalEmailVerified`).
- **Live sync:** catch-up requests are coalesced, and failures stop instead of retrying in a loop.
- **Repository:** `.env` and `data/` are ignored, and no secrets were found in the code.

## Findings

| #   | Severity   | Finding                                                                                                                                                                 |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | High       | The sign-in rate limit trusts `X-Forwarded-For` and `CF-Connecting-IP` from any client. Anyone who reaches the server directly can fake a new address on every attempt. |
| 2   | High       | The account lockout is per account. Anyone who knows a username can keep that account locked by sending wrong passwords.                                                |
| 3   | High       | Registration is open by default and there is no storage quota. Once Linkr is public, strangers can sign up and fill the disk.                                           |
| 4   | Medium     | JSON requests have no size limit, including sign-in and sign-up, so very large bodies can exhaust memory.                                                               |
| 5   | Medium     | The Pocket ZIP import doesn't limit the uncompressed size (zip bomb).                                                                                                   |
| 6   | Medium     | The app sends no Content-Security-Policy, so nothing backs up the HTML sanitising.                                                                                      |
| 7   | Medium     | `hono` and `@hono/node-server` have moderate advisories (path and middleware bypass).                                                                                   |
| 8   | Medium     | Each user can open any number of live-sync streams.                                                                                                                     |
| 9   | Low-Medium | The AI-key encryption key derives from `data/auth-secret.key`, so a copy of `data/` can decrypt the stored keys.                                                        |
| 10  | Low        | The private-address blocklist misses the 6to4 (`2002::/16`) and Teredo (`2001::/32`) IPv6 ranges.                                                                       |
| 11  | Low        | Emails are never verified: someone can register with another person's address, and password accounts can't add Google sign-in later.                                    |
| 12  | Low        | The only password rule is a minimum of 8 characters; common passwords are accepted.                                                                                     |
| 13  | Low        | Development tools have advisories: critical in `cross-spawn`, moderate in esbuild, drizzle-kit and shadcn. The running server doesn't use them.                         |
| 14  | Info       | Saved page text reaches AI prompts (prompt injection). Impact is limited: AI has no actions, answers are sanitised, and suggested links are verified.                   |

## Plan

### Phase 1: quick hardening

- [ ] Add a `TRUST_PROXY` setting, and read forwarded-IP headers only from the trusted proxy, such as the local tunnel (#1).
- [ ] Lock out per account and address, so a stranger can't lock someone else out (#2).
- [ ] Add a global JSON body limit of about 1 MB, keeping the larger limits on uploads and imports (#4).
- [ ] Unzip only the CSV entries in the Pocket import, with a total uncompressed cap (#5).
- [ ] Cap live-sync streams at about 20 per user (#8).
- [ ] Upgrade `hono`, `@hono/node-server` and the development tools (#7, #13).

### Phase 2: before opening Linkr to the internet

- [ ] Add a Content-Security-Policy that still allows web embeds, videos and the PDF reader (#6).
- [ ] Make registration closed by default or invite-only, and add a per-user storage quota (#3).
- [ ] Add the missing IPv6 ranges to the private-address blocklist (#10).

### Phase 3: larger upgrades

- [ ] Add email verification and password reset (needs SMTP), and "Link Google" in Settings for signed-in users (#11).
- [ ] Add two-step sign-in with an authenticator app.
- [ ] Reject common and breached passwords (#12).
- [ ] Allow a separate `SECRETS_KEY` for encrypting AI keys, kept outside `data/` (#9).
- [ ] Add a CI job that runs Semgrep, OSV-Scanner and Gitleaks on every push and pull request.
