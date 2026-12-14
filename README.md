<div align="center">

# claudex-cli

Manage and switch multi-provider configs for Claude Code (`claudex`) and OpenAI Codex (`codexx`)<br />
with isolated credentials, atomic backups, and automatic Codex daemon reload.

![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18-339933?style=flat&logo=node.js&logoColor=white)
![Version](https://img.shields.io/badge/Version-0.2.0-2563EB?style=flat)
![Tests](https://img.shields.io/badge/Tests-360%20passed-16A34A?style=flat)
![License](https://img.shields.io/badge/License-MIT-64748B?style=flat)

[Quickstart](#quickstart) · [Commands](#commands) · [Architecture](#architecture) · [Troubleshooting](#troubleshooting) · [中文文档](README_cn.md)

</div>

> **Note:** Two CLIs ship in one package — `claudex` for Claude Code and `codexx` for OpenAI Codex. Both preserve your existing settings, back up before every write, and support one-command rollback.

## Why claudex-cli

| Approach | Credential Isolation | Codex Daemon Sync | Rollback Safety |
| :--- | :--- | :--- | :--- |
| Hand-editing JSON / TOML | Keys scattered across dotfiles | Manual restart required | None |
| Shell `export` overrides | Leaks across terminals; ignored by GUI apps | Breaks Desktop App / IDE | None |
| **claudex-cli** | Per-provider `0600` files + `~/.codex/.env` | Auto-restarts `codex app-server daemon` | Pre-change snapshot + `revert` |

- **Best for:** Developers switching across OpenRouter, self-hosted proxies, and official accounts on Claude Code and Codex CLI / Desktop / IDE.
- **Not for:** Managing team-wide cloud secrets or replacing an API gateway proxy server.

## Quickstart

**Prerequisites**
- Node.js `>= 18`
- Claude Code (`claude`) and/or OpenAI Codex (`codex`) installed

### Option 1: Let an AI Agent install it

```text
Install and initialize claudex-cli from https://github.com/guihai24/claudex-cli (main branch).
1. Verify `node -v` is >= 18; stop and report if lower.
2. Install globally with `npm i -g 'git+https://github.com/guihai24/claudex-cli.git#main'` (never install `claudex-cli` from the npm registry).
3. Run `claudex init` and `codexx init` to configure shell helpers and state directories.
4. Do not invent API keys; ask me before running `claudex add` or `codexx add`.
5. Verify success by running `claudex --version` and `codexx --version` and reporting the output.
```

### Option 2: Manual install

```bash
npm i -g 'git+https://github.com/guihai24/claudex-cli.git#main'
claudex init
codexx init
```

> [!IMPORTANT]
> Always quote the git URL in `zsh` to avoid glob errors, and **never** run `npm i -g claudex-cli` — the package with that name on the npm registry is an unrelated project without `codexx`.

**Claude Code (`claudex`) — add, switch, verify, run**

```bash
CLAUDEX_API_KEY="sk-your-key" claudex add --name openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --sonnet-model anthropic/claude-sonnet-4.5 --no-input
claudex use openrouter
claudex test
claudex
```

Expected output:

```text
📌 Current provider: openrouter
✅ Test OK: openrouter (200)
```

**OpenAI Codex (`codexx`) — add, switch, run**

```bash
CODEXX_API_KEY="sk-your-key" codexx add --name anyrouter \
  --base-url https://anyrouter.top/v1 \
  --model gpt-5.4 --wire-api responses --no-input
codexx use anyrouter
codexx
```

Expected output:

```text
✅ Switched to provider: anyrouter
   Endpoint: https://anyrouter.top/v1
   Model: gpt-5.4
🔄 Restarted Codex app-server daemon to load updated config.
```

## Commands

### `claudex` (Claude Code)

| Command | Description |
| :--- | :--- |
| `claudex` / `claudex --continue` | Launch `claude` with the active provider settings |
| `claudex menu` | Open interactive provider & native mode menu |
| `claudex add` / `edit` / `remove` / `list` | Manage per-provider `~/.claude/settings.<name>.json` |
| `claudex use <name\|index>` | Switch active provider |
| `claudex test [name]` / `doctor` | Probe API connectivity and diagnose env conflicts |
| `claudex native <on\|off\|status\|profile>` | Toggle Native runtime guidance and provider tuning |
| `claudex stats [--week\|--month\|--json]` | Inspect local Claude Code token and cost usage |
| `claudex --version` / `claudex update` | Show local version, update time, remote latest; self-update |

### `codexx` (OpenAI Codex)

| Command | Description |
| :--- | :--- |
| `codexx` / `codexx <codex args>` | Launch or passthrough to `codex` with active credentials |
| `codexx --resume [--include-subagents]` | Resume past sessions across all providers for current `cwd` |
| `codexx add` / `edit` / `remove` / `list` | Manage provider profiles in `~/.config/claudex-cli/codex-providers/` |
| `codexx use <name\|index>` | Surgically update `config.toml`, `auth.json`, `.env`, and restart daemon |
| `codexx sync-review [model]` | Sync Codex `model_catalog_json` auto-review model |
| `codexx doctor` / `reconcile` / `audit` | Diagnose drift, accept external edits, inspect audit log |
| `codexx restore [id\|latest]` / `revert` | Restore a timestamped backup or roll back to pre-claudex state |
| `codexx --version` / `codexx update` | Show local version, update time, remote latest; self-update |

## Architecture

```mermaid
flowchart LR
    U["User / Agent"] -->|claudex use| CS["~/.claude/settings.name.json"]
    CS -->|claude --settings| CC["Claude Code CLI"]
    U -->|codexx use| TOML["~/.codex/config.toml + auth.json + .env"]
    TOML -->|auto restart if running| D["codex app-server daemon"]
    D -->|model/list + responses| CX["Codex CLI / App / IDE"]
```

- **Surgical TOML editing:** `codexx` writes only `[model_providers.claudex-*]` blocks plus top-level `model`, `model_provider`, and `model_reasoning_effort`, verified post-write to leave all other settings untouched.
- **Daemon consistency:** Switching, editing, restoring, or reverting automatically restarts a running `codex app-server daemon`, preventing stale `modelProviderNotConfigured` errors on newly added providers.
- **Credential safety:** Provider secrets are stored with `0600` permissions; existing ChatGPT OAuth tokens are automatically backed up before overwriting (`codexx restore-chatgpt`).
- **Transparent self-update:** `--version` and `update` report local version, update timestamp, and remote GitHub `main` version, recording install metadata for npm global installs.

## Reference & Troubleshooting

<details>
<summary>Configuration paths, Native mode & local development</summary>

- **Claude Code files:** `~/.claude/settings.json` (global defaults), `~/.claude/settings.<name>.json` (per-provider), `~/.config/claudex-cli/current-provider`.
- **Codex files:** `~/.codex/config.toml`, `~/.codex/auth.json`, `~/.codex/.env`, `~/.config/claudex-cli/codex-providers/*.json`, `~/.config/claudex-cli/codex-backups/`.
- **Install metadata:** `~/.config/claudex-cli/install-meta.json` (tracks version, commit, and last update timestamp).
- **Local development & tests:**

```bash
git clone https://github.com/guihai24/claudex-cli.git
cd claudex-cli
npm install
npm test
```

</details>

<details>
<summary id="troubleshooting">Troubleshooting (Top 3)</summary>

1. **`modelProviderNotConfigured` after adding a Codex provider:** Update to `v0.2.0+` (`codexx update`) so `codexx` auto-restarts the daemon, or run `codex app-server daemon restart` once manually.
2. **Stale shell env overriding active provider:** Run `claudex doctor` or `codexx doctor` to detect conflicting `ANTHROPIC_*` / `OPENAI_API_KEY` shell exports.
3. **Want to uninstall cleanly:** Run `codexx revert --yes` first to restore `~/.codex/` to its pre-claudex snapshot, then `npm uninstall -g claudex-cli`.

</details>

| Document | Purpose |
| :--- | :--- |
| [docs/codexx-spec.md](docs/codexx-spec.md) | Codex switching architecture, atomic backup, and drift rules |
| [docs/reliability-hardening-spec.md](docs/reliability-hardening-spec.md) | Native runtime reliability and routing policy |
| [docs/product-plan.md](docs/product-plan.md) | Product scope and milestone plan |
| [docs/native-roadmap.md](docs/native-roadmap.md) | Native mode benchmark and autotuning roadmap |

## License

[MIT](LICENSE)
