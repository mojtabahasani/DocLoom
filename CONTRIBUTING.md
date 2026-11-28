# Contributing to DocLoom

Thank you for your interest in contributing to **DocLoom**! Contributions to parsers, bidirectional (`LTR`/`RTL`) typography, export formats, accessibility, documentation, and security test vectors are very welcome.

---

## Development Setup

### Prerequisites
- **Node.js** `>= 20` (Node `22` LTS recommended; matches CI)
- **npm** `>= 10`
- **Chromium / Google Chrome** (optional; only needed for `npm run test:e2e` and server-side CDP PDF export)

### Clone & Verify
```bash
git clone https://github.com/mojtabahasani/DocLoom.git
cd DocLoom
npm ci
npm run build
npm test
npm run guard:ratchet
```

To automatically rebuild `dist/DocLoom.html` and `dist/pwa/` whenever files under `src/` change:
```bash
npm run dev
```

To run the local zero-dependency companion server on `http://127.0.0.1:7123`:
```bash
npm run server
```

---

## Design Principles & Coding Guidelines

1. **Zero-Runtime-Bloat & `< 900 KB` Single-File Cap:**
   DocLoom ships as a single offline HTML file with embedded WOFF2 fonts. Keep client dependencies minimal and implement parsers in clean, dependency-free ES modules wherever practical.
2. **Source vs. Dist Separation:**
   Never edit `DocLoom.html` or `dist/*` directly. Edit source modules in `src/`, `pwa/`, or `server/` and run `npm run build`.
3. **First-Class Bilingual & Bidirectional Support (`EN` / `FA`):**
   - Add UI labels to both `en` and `fa` tables in `src/js/core/i18n.js` and add coverage in `tests/i18n.test.mjs`.
   - Use CSS Logical Properties (`margin-inline-start`, `padding-inline-end`, `border-inline-start`, `text-align: start`) instead of physical `left`/`right` layout properties.
   - Keep directional controls (prev/next buttons, sliders, progress bars) explicitly `LTR`.
4. **Archive, Never Destroy:**
   Do not introduce unapproved `fs.rm`, `fs.unlink`, or `db.del` calls; see `tests/no-destroy.test.mjs` for the non-destructive retirement contract.
5. **Accessibility & Security:**
   New modals, drawers, or interactive widgets must remain keyboard-accessible (`WCAG 2.1 AA`) and sanitize any untrusted HTML via `src/js/content/sanitize.js`.

---

## Pull Request Checklist

Before opening a Pull Request, please verify:
- [ ] `npm run build` succeeds and stays well below the `900 KB` single-file limit.
- [ ] `npm test` passes all unit and server integration tests (add tests for new behavior or bug fixes).
- [ ] `npm run guard:ratchet` reports `0` new static guardrail violations.
- [ ] Both `EN` (`LTR`) and `FA` (`RTL`) UI modes render cleanly if UI/CSS was touched.
