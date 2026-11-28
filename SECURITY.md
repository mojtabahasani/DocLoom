# Security Policy

## Supported Versions

Security updates are applied to the latest minor release track:

| Version | Supported |
|---|---|
| `1.4.x` | Yes |
| `< 1.4.0` | No |

---

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report vulnerabilities privately via one of the following channels:
1. **GitHub Private Vulnerability Reporting:** Use the **Report a vulnerability** button under the [Security Advisories](https://github.com/mojtabahasani/DocLoom/security/advisories/new) tab of this repository.
2. **Email:** Send a detailed report (reproduction payload or steps, affected module, and impact) to `123mojtabahasani@gmail.com` with `[DocLoom Security]` in the subject line.

You can expect an initial acknowledgment within **72 hours** and a remediation plan or patch release timeline shortly after triage.

---

## Security Architecture & In-Scope Surfaces

DocLoom is designed for local, offline-first processing of untrusted Markdown, HTML, legacy binary spreadsheets, and prepared XML reports. Security reviews and fuzzing are especially welcome across five core boundaries:

### 1. HTML & SVG Sanitizer (`src/js/content/sanitize.js`)
- All rendered Markdown, pasted HTML, imported ledger tables, and exported standalone documents pass through an allowlist-based DOM sanitizer.
- Verified against **48 XSS regression vectors** in `tests/sanitize.test.mjs` and browser-level execution checks in `tests/e2e/xss.spec.mjs` (`javascript:`/`data:`/`vbscript:` URIs, SVG event handlers, `<foreignObject>`, `<math>`, CSS expression injection, and DOM clobbering).

### 2. Untrusted Binary & Coordinate File Parsers (`src/js/bank/`, `src/js/saba/`)
- **OLE2/CFB & BIFF8 `.xls` Decoder (`cfb.js`, `biff.js`)**: Pure JavaScript parser with sector chain bounds/cycle guards, `CONTINUE` record boundary validation, and zero dynamic code evaluation (`eval` / `new Function`).
- **`.xlsx`, SpreadsheetML & FastReport `.fp3` XML (`sheet-read.js`, `fp3.js`)**: Pure-JS XML tokenizers that do not resolve external entities (XXE-safe by construction) and enforce memory bounds on archive decompression.

### 3. Companion Server Isolation (`server/lib/security.js`, `server/index.js`)
- **Loopback-by-default:** Binds strictly to `127.0.0.1` unless LAN sharing is explicitly toggled at runtime with PIN authentication.
- **CSRF Protection (`csrfOk`):** Mutating `/api/*` requests require both custom header `X-DocLoom: 1` and exact `Origin === Host` verification.
- **Brute-Force Lockout (`LoginLimiter`):** Enforces both per-IP (`5` attempts) and global (`20` attempts across all LAN addresses) lockouts to defeat DHCP-rotation PIN guessing while keeping local loopback exempted.
- **Filesystem Confinement (`confine` & `PROTECTED_NAMES`):** Resolves symlinks via `fs.realpathSync` to keep reads/writes strictly within configured root directories, blocks dot-directories and `node_modules`, and unconditionally blocks overwriting coding-agent instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `SKILL.md`, `MEMORY.md`).

### 4. Service Worker & Revocable Share Safety (`pwa/sw.js`)
- Explicitly excludes `/api/*`, `/render`, and `/s/*` routes from Service Worker caching so revoked or expired share links are never served from stale local cache (`tests/sw.test.mjs`).

### 5. Static Secret & Destructive-Call Guards
- `MD-SECRET` (`npm run guard:ratchet`) scans JS and HTML sources to ensure no API keys or tokens are ever bundled into the single-file `DocLoom.html` artifact.
- `tests/no-destroy.test.mjs` statically audits every filesystem and IndexedDB call to guarantee non-destructive archival behavior.
