# DefoldTools

Tools for the [Defold](https://defold.com) game engine, built during a graduation internship. The games they target are made by the internship company (e.g. "Rode Draad", a daily word-connections puzzle). The repo holds two independent tools; there is no shared code between them.

| Tool | Folder | Stack | Runs where |
|---|---|---|---|
| Build Manager | [BuildManager/](BuildManager) | Lua 5.2 (Defold editor script) + GitHub Actions + Python | Inside the Defold editor, and in CI of a game repo |
| Audit Tool | [AuditTool/](AuditTool) | Plain browser JS (ES modules, no framework, no build step) + tiny Node server | Local web page for QA-testing HTML5 builds |

## Build Manager

Copied into the `tools/` folder of a Defold game project; it is not run from this repo.

- [build_manager.editor_script](BuildManager/build_manager.editor_script): Defold editor UI (Project â†’ Build Manager). Reads/writes settings in `.github/build.json` of the game project, then calls `editor.bob(...)` per platform. Can zip output, install/launch on devices, and host HTML5 builds locally.
- [custom_bundle_patcher.lua](BuildManager/custom_bundle_patcher.lua): `M.patch_bundle(platform, settings, data)` patches the game's own Lua files (platform.lua, config.lua, A/B tester, etc.) before bundling. Maps platforms to company targets (`html5`â†’`POKI`, desktopâ†’`STEAM`, â€¦).
- [workflows/](BuildManager/workflows): `build.yml` + `read_config.py` go in the game repo's `.github/workflows/`; they read the same `build.json` to build a platform matrix in CI, so local and CI builds match.
- All settings and their keys are documented in [BuildManager/readme.md](BuildManager/readme.md). Keep that table in sync when adding a setting.
- Editor-script globals available: `editor`, `pprint`, `json`, `props` (see `.luacheckrc`).

## Audit Tool

A single page ([index.html](AuditTool/index.html)) with four panels in a CSS grid, communicating over an `EventTarget` bus: tests checklist, game iframe, stats, event log.

Run: `cd AuditTool && npm start` â†’ http://localhost:8080 (no dependencies; `server.js` is a static server). `vite.config.mjs` exists as an alternative dev server with the same middleware.

How it works:
- **Loading a build**: drop a bundle folder or `.zip` (stored in Cache Storage, served by the service worker [sw.js](AuditTool/sw.js) under `game/`), or a remote URL (served via `game/remote/<base64url>/â€¦` â†’ [proxy.js](AuditTool/proxy.js), which injects `bridge.js` into the HTML).
- **[bridge.js](AuditTool/bridge.js)** runs *inside* the game iframe: hooks `console`, network (`window.__auditAddResponseHook`), errors, can fake `Date` (date override), and forwards everything to the parent via `postMessage` (`send(type, name, data, level)`). Exposes `window.AuditTool` (`event`, `log`, `pause`, `addTests`) for games to call.
- **Game-specific logic**: when the game logs `game_config=â€¦`, bridge calls [game_specific/game-detector.js](AuditTool/game_specific/game-detector.js), which maps `game_id` to a module (e.g. `RODE_DRAAD` â†’ `rodeDraad.js`). Each game module can patch console/network, read/write Defold saves (IndexedDB `/data`, via [save-game.js](AuditTool/game_specific/save-game.js)) and add its own tests from `game_specific/tests/<game>.json`. To support a new game: add a case in game-detector, a module, and a tests JSON.
- **Tests**: default checklist in [panels/tests.json](AuditTool/panels/tests.json); automated checks in [panels/auto-tests.js](AuditTool/panels/auto-tests.js) linked via the `auto` field.
- **Two storage modes** (`prepareStorage()` in game-panel.js picks one): browsers only allow service workers on https or localhost.
  - `'sw'` (https / localhost): dropped builds go to Cache Storage, served by `sw.js`; `sw.js` also handles `game/remote/â€¦`.
  - `'server'` (plain http from another machine, e.g. `http://192.168.x.x:8080`): dropped builds are uploaded file-by-file (`PUT /api/builds/<32-hex id>/<path>`) to [builds-api.js](AuditTool/builds-api.js), stored in `<os tmpdir>/audit-tool-builds`, served at the same `game/<id>/â€¦` URLs, deleted after 24h (5 GB total cap). `game/remote/â€¦` is served by `proxy.js` instead of the SW.
  - Both modes use the same URLs, so the rest of the code doesn't care which is active. Static hosting (no Node server) only works over https.
- Optional https for `server.js`: `HTTPS_KEY`/`HTTPS_CERT` env vars pointing to PEM files.
- **`/proxy` security**: requests from this machine can reach anything (e.g. LAN dev servers). Remote users (non-loopback, or any `X-Forwarded-For`/`Forwarded`/`X-Real-IP` header) are blocked from private/local addresses, checked at DNS-lookup time and on every redirect, using separate keep-alive agents (`REMOTE_AGENTS`) so they never reuse a local user's socket. Keep these guarantees when changing the proxy.
- `/api/sizes` appends to `panels/sizes.json` (open to everyone, capped at 200 entries).

Conventions:
- **Bilingual UI (English + Dutch)**: every user-facing string needs both `en` and `nl` (`title_en`/`title_nl` in test JSON; `data-i18n` keys + dictionaries in panels, via `translateElement` in [settings.js](AuditTool/panels/settings.js)).
- Themes: dark, light, midnight, contrast (`data-theme` on `<html>`); use the CSS variables in `styles.css`.
- No npm packages or bundler; keep it vanilla ES modules. `bridge.js` is a classic IIFE script (it's injected into arbitrary game pages), so keep it ES5-ish and defensive.
- 4-space indent, single quotes in JS.

## Lint & CI (`.github/workflows/`)

Runs on every push for all `*.lua`, `*.script`, `*.gui_script`, `*.render_script`, `*.editor_script`:
- **luacheck** with [.luacheckrc](.luacheckrc) (Lua 5.2, max line 200).
- **StyLua** `--check` with [.stylua.toml](.stylua.toml): 4 spaces, 120 columns, double quotes, always use call parentheses. Format Lua with `stylua .` before committing.
- **actionlint** on workflow YAML.

There are no automated tests for the JS; verify Audit Tool changes by running it and loading a build.

## Working environment

Developer is on Windows (PowerShell). Code comments and docs are in English; the UI is EN/NL.
