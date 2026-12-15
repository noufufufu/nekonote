# Nekonote

## Overview

**Nekonote** is a lightweight toolkit for observing DOM interactions in modern web apps (such as React / Base Web SPAs) and building standalone browser **bookmarklets** that automate repetitive UI tasks — with no browser extensions and no external network requests.

## Features & Design Principles

- **Zero Extensions, Zero External Requests**: Runs purely inside the target browser tab as a bookmarklet, making it easy to inspect and audit.
- **Observe First, Automate Accurately**: `observer.js` records user events and `MutationObserver` diffs as JSON Lines (`.jsonl`) so you can design selectors and wait conditions from real DOM behavior rather than guesswork.
- **Lightweight Runtime & Optional Fairy Overlay**: `runtime.js` provides a click-blocking mask, centered progress HUD, live DOM waiting, and smooth scrolling (including nested scroll containers). `fairy.js` adds an optional firefly-like Canvas overlay that visually guides each click and scan so users can see what is happening.
- **64KB-Aware Bookmarklet Builder**: `build-bookmarklet.js` bundles core + target scripts using minimal URL encoding (staying under Chrome's 64KB bookmark URL limit) and runs round-trip decode + syntax checks automatically.

---

## 概要

**Nekonote** は、React / Base Web などのモダンな Web アプリ上での画面操作と DOM 変化を観測し、繰り返し作業を自動化する**ブックマークレット（`javascript:...`）**を作成するための軽量ツールキットです。ブラウザ拡張機能や外部通信を使わず、単体で安全・シンプルに動く自動化スクリプトを構築できます。

## 特徴と設計方針

- **拡張機能なし・外部通信なし**: ブラウザのブックマークだけで動作し、外部通信を一切行わないため、第三者でもコードの安全性を確認しやすい設計です。
- **観測ログベースの確実な自動化**: DevTools Console に `observer.js` を貼って手動操作と DOM 変化を JSONL 形式で記録できるため、推測に頼らず正確なセレクタや待機条件を実装できます。
- **軽量ランタイムとオプション演出**: `runtime.js` が誤操作防止マスク・中央ステータス表示・DOM 待機・内部スクロール対応を提供し、オプションの `fairy.js` を組み合わせると「妖精さん」が操作箇所を案内する視覚演出を追加できます。
- **64KB 制限対応のビルド＆検証**: 最小限の URL エンコードで Chrome のブックマーク長制限（64KB）に配慮しつつ、往復デコード一致と構文チェックを自動で行います。

---

## Project Structure

Nekonote separates the reusable **core toolkit** (tracked in Git) from **user-specific targets and logs** (ignored via `.gitignore`).

| Path | Role | Tracked |
| --- | --- | --- |
| `observer.js` | DevTools Console script that records user actions and DOM mutations as `.jsonl` | Core |
| `runtime.js` | Shared automation runtime (blocking mask, progress HUD, DOM waiters, click/scroll helpers) | Core |
| `fairy.js` | Optional Canvas firefly overlay (cubic Bezier flight, scan sweep, idle figure-eight hover) | Core |
| `fairy-garden.html` | Standalone local test page to preview `fairy.js` + `runtime.js` | Core |
| `build-bookmarklet.js` | Bundles `runtime.js` (+ optional `fairy.js`) + `targets/<name>/script.js` into `dist/<name>/` | Core |
| `targets/<name>/script.js` | Target-specific automation script and control panel | User (`.gitignore`) |
| `targets/<name>/analysis.md` | Selector notes and state-transition specs extracted from logs | User (`.gitignore`) |
| `targets/<name>/log/` | Recorded `.jsonl` observation logs | User (`.gitignore`) |
| `dist/<name>/` | Built `bundle.js`, `bookmarklet.txt`, `bundle-fairy.js`, `bookmarklet-fairy.txt` | User (`.gitignore`) |

---

## Workflow

### 1. Observe DOM & User Actions (`observer.js`)

1. Open the target web page in a desktop browser.
2. Open DevTools Console, paste the contents of `observer.js`, and press Enter. A floating control panel appears in the bottom-right corner.
3. Click **Start**, perform the manual workflow you want to automate, then click **Stop & Copy** (or **DL** to save as `.jsonl`).
4. Save the log under `targets/<name>/log/`.

> **Tip:** Record edge cases in addition to the happy path — e.g., async in-progress → completion, error banners, existing-item reuse, and pagination boundaries — so every branch is grounded in observed DOM transitions.

### 2. Analyze the Log

Because raw `.jsonl` logs often exceed 1,000 lines, filter user events (`entry.e`) and key mutations (toasts, alerts, dialogs, buttons, pagination) with a small script first, then inspect only the relevant lines. Document stable selectors and state transitions in `targets/<name>/analysis.md`.

### 3. Implement `targets/<name>/script.js`

- Keep generic UI/DOM utilities (waiting, clicking, scrolling, masking, progress HUD) in `runtime.js`.
- Keep optional visual effects isolated in `fairy.js` (`runtime.js` auto-detects `typeof createFairy === 'function'`).
- Put site-specific steps and control panel UI in `targets/<name>/script.js`.
- Add a hostname/pathname guard at the top of your target script so accidental clicks on other sites exit safely.

### 4. Build & Verify Bookmarklets

Requires Node.js (no external npm dependencies):

```bash
node --check fairy.js
node --check runtime.js
node --check targets/<name>/script.js

node build-bookmarklet.js          # Build all targets under targets/*/script.js
node build-bookmarklet.js <name>   # Build specific target(s) only
```

For each target, `build-bookmarklet.js` outputs:

- `dist/<name>/bundle.js` & `dist/<name>/bookmarklet.txt` — Core version (without fairy overlay)
- `dist/<name>/bundle-fairy.js` & `dist/<name>/bookmarklet-fairy.txt` — With fairy overlay

Every build verifies that `decodeURIComponent()` restores the exact compact source and parses cleanly via `new Function()`.

---

## Observer Log Format (`observer.js`)

Each line in the exported `.jsonl` file is a single JSON object with a relative timestamp `ts` (ms since recording started):

- **Metadata (`meta: true`)**: Initial line containing `url` (origin + pathname, without query/hash), `title`, and `startedAt`.
- **User Event (`e`)**: Captures `click`, `input`, `change`, `submit`, special `keydown` keys, plus `pointerdown` / `mousedown` / `focus` on form/popover controls. Calls `observer.takeRecords()` immediately before logging each event to preserve causal ordering.
- **Attribute Mutation (`m: "@"`)**: Records tracked attributes (`id`, `name`, `role`, `type`, `class`, `disabled`, `hidden`, `open`, `checked`, `selected`, `value`, `placeholder`, `aria-*`, `data-*`).
- **Child List Mutation (`m: "c"`)**: Records added (`+`) and removed (`-`) nodes along with interactive descendant controls (`c`).
- **Text Mutation (`m: "t"`)**: Records `characterData` updates (`x`).

Noise and sensitive fields are filtered automatically:
- `script`, `style`, `noscript`, `meta`, `link`, internal `svg` shapes, and Nekonote's own UI are ignored.
- `input[type="password"]` values are masked as `"password"`.

---

## Implementation Notes & Best Practices (React / Base Web / SPAs)

1. **Never cache DOM references across steps**
   - Modern SPAs frequently re-render and replace nodes. Always re-query elements (`drawer`, `popover`, `input`, `button`, etc.) live from `document`.
2. **Prefer stable selectors**
   - Prefer: `data-testid`, `data-tracking-name`, `data-baseweb`, `placeholder`, `aria-label`, `role`, and visible text.
   - Avoid: dynamic IDs (`bui123`, `:r1:`) and generated CSS-in-JS / Styletron classes (`_css-...`).
3. **Opening Base Web `Select` components**
   - Click an inner child (`firstElementChild`, `input[role="combobox"]`, or `svg[data-baseweb="icon"]`) rather than the outer `div[data-baseweb="select"]`.
   - Note that `SVGElement` may not expose `.click()`; fall back to dispatching `MouseEvent('click')`.
4. **Handling Base Web `DatePicker` / calendars**
   - Calendar opening may respond to `focusin`; dispatch it only for date inputs, not globally in generic clicks.
   - Month/year dropdowns inside nested popovers can be fragile; prefer `Previous month.` / `Next month.` buttons when available, and focus the navigation button briefly before clicking if input `blur` triggers a re-render.
5. **Nested scroll containers**
   - Scrollable popovers (e.g., time pickers) require scrolling the nearest scrollable ancestor (`overflow-y: auto | scroll`) rather than `window`. `runtime.js` handles this automatically.
6. **Concurrent success/error monitoring & in-place table updates**
   - After form submission, race success signals (toast / dialog close) against error notifications (`[role="alert"]`) so failures are detected immediately.
   - Some SPA tables reuse existing `<tr>` elements and rewrite text nodes in place instead of inserting new rows; check target row content and button state rather than row counts.
7. **Pagination & loading stability**
   - Some paginators keep the "Next" button enabled past the last page and display an empty-state indicator instead. Wait ~200–300ms after loading indicators disappear before treating an empty state as final.
8. **Trusted Types & 64KB bookmarklet limit**
   - Never use `innerHTML`; build UI with `document.createElement` and `textContent`.
   - Encode only URL-significant characters (`%`, `#`, `?`, whitespace, newlines, `<`, `>`, `"`, `\`) instead of full `encodeURIComponent()`, which can triple UTF-8/Japanese string size and exceed Chrome's 65,535-character bookmark limit.

---

## Previewing the Fairy Overlay

Open `fairy-garden.html` directly in a browser to preview `fairy.js` and `runtime.js` (flight curves, tap ripples, scan sweeps, idle hovering, and smooth scrolling) without connecting to any external site.

---

## Disclaimer

Automating interactions on third-party websites may be restricted or prohibited by their Terms of Service. Use Nekonote responsibly and at your own risk.
