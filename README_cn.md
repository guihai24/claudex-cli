<div align="center">

# claudex-cli

统一管理并切换 Claude Code（`claudex`）与 OpenAI Codex（`codexx`）多服务商配置<br />
提供隔离凭据、原子备份与 Codex 后台 daemon 自动重载。

![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18-339933?style=flat&logo=node.js&logoColor=white)
![Version](https://img.shields.io/badge/Version-0.2.0-2563EB?style=flat)
![Tests](https://img.shields.io/badge/Tests-360%20passed-16A34A?style=flat)
![License](https://img.shields.io/badge/License-MIT-64748B?style=flat)

[快速开始](#快速开始) · [高频命令](#高频命令) · [架构与机制](#架构与机制) · [常见排障](#常见排障) · [English](README.md)

</div>

> **说明：** 一个 npm 包同时提供两个命令 —— `claudex` 管理 Claude Code，`codexx` 管理 OpenAI Codex。两者均保留原有配置、写入前自动备份，并支持一键回滚。

## 为什么用 claudex-cli

| 方案 | 凭据隔离 | Codex Daemon 同步 | 回滚安全 |
| :--- | :--- | :--- | :--- |
| 手动编辑 JSON / TOML | 密钥分散在多个配置文件 | 需手动重启后台进程 | 无 |
| Shell `export` 覆盖 | 跨终端易串号，GUI 应用不生效 | Desktop App / IDE 失效 | 无 |
| **claudex-cli** | 按服务商 `0600` 独立存储 + `~/.codex/.env` | 自动重启 `codex app-server daemon` | 首次快照 + `revert` 一键回滚 |

- **适合：** 在 Claude Code 与 Codex CLI / Desktop / IDE 间频繁切换官方账号、OpenRouter 及自建中转站的开发者。
- **不适合：** 团队级云端密钥托管或替代 API 网关反向代理服务。

## 快速开始

**前置要求**
- Node.js `>= 18`
- 已安装 Claude Code（`claude`）和/或 OpenAI Codex（`codex`）

### 方式 1：交给 AI Agent 自动安装

```text
从 https://github.com/guihai24/claudex-cli（main 分支）安装并初始化 claudex-cli：
1. 检查 `node -v` 是否 >= 18，不满足则停止并报告。
2. 执行 `npm i -g 'git+https://github.com/guihai24/claudex-cli.git#main'` 全局安装（严禁从 npm 官方源安装同名包 `claudex-cli`）。
3. 执行 `claudex init` 和 `codexx init` 初始化 shell helper 与状态目录。
4. 不要编造 API Key，添加服务商前先向我索取参数。
5. 运行 `claudex --version` 和 `codexx --version` 验证安装并回报输出。
```

### 方式 2：手动安装

```bash
npm i -g 'git+https://github.com/guihai24/claudex-cli.git#main'
claudex init
codexx init
```

> [!IMPORTANT]
> 在 `zsh` 中务必给 git URL 加单引号避免通配符报错；**严禁**执行 `npm i -g claudex-cli` —— npm 上的同名包是无关项目，不含 `codexx` 且会覆盖本工具。

**Claude Code（`claudex`）—— 添加、切换、测试、启动**

```bash
CLAUDEX_API_KEY="sk-your-key" claudex add --name openrouter \
  --base-url https://openrouter.ai/api/v1 \
  --sonnet-model anthropic/claude-sonnet-4.5 --no-input
claudex use openrouter
claudex test
claudex
```

预期输出：

```text
📌 当前服务商: openrouter
✅ 测试通过: openrouter (200)
```

**OpenAI Codex（`codexx`）—— 添加、切换、启动**

```bash
CODEXX_API_KEY="sk-your-key" codexx add --name anyrouter \
  --base-url https://anyrouter.top/v1 \
  --model gpt-5.4 --wire-api responses --no-input
codexx use anyrouter
codexx
```

预期输出：

```text
✅ 已切换到服务商: anyrouter
   接入点: https://anyrouter.top/v1
   模型: gpt-5.4
🔄 已重启 Codex app-server daemon 以加载最新配置。
```

## 高频命令

### `claudex`（Claude Code）

| 命令 | 说明 |
| :--- | :--- |
| `claudex` / `claudex --continue` | 以当前服务商配置启动 `claude` |
| `claudex menu` | 打开交互式菜单管理服务商与 Native 模式 |
| `claudex add` / `edit` / `remove` / `list` | 增删改查 `~/.claude/settings.<name>.json` |
| `claudex use <name\|index>` | 切换当前激活服务商 |
| `claudex test [name]` / `doctor` | 连通性探测与环境变量冲突诊断 |
| `claudex native <on\|off\|status\|profile>` | 开关 Native 运行时优化与策略档位 |
| `claudex stats [--week\|--month\|--json]` | 查看本地 Claude Code 用量与费用统计 |
| `claudex --version` / `claudex update` | 查看当前版本、更新时间、远端最新版；一键自更新 |

### `codexx`（OpenAI Codex）

| 命令 | 说明 |
| :--- | :--- |
| `codexx` / `codexx <codex 参数>` | 以当前激活凭据启动或透传 `codex` |
| `codexx --resume [--include-subagents]` | 在当前目录跨服务商恢复历史会话 |
| `codexx add` / `edit` / `remove` / `list` | 管理 `~/.config/claudex-cli/codex-providers/` 下的配置 |
| `codexx use <name\|index>` | 局部更新 `config.toml`、`auth.json`、`.env` 并自动重启 daemon |
| `codexx sync-review [model]` | 同步 Codex `model_catalog_json` 自动审批模型 |
| `codexx doctor` / `reconcile` / `audit` | 诊断漂移、接受外部修改、查看审计日志 |
| `codexx restore [id\|latest]` / `revert` | 恢复指定备份或一键回滚到首次使用前状态 |
| `codexx --version` / `codexx update` | 查看当前版本、更新时间、远端最新版；一键自更新 |

## 架构与机制

```mermaid
flowchart LR
    U["用户 / Agent"] -->|claudex use| CS["~/.claude/settings.name.json"]
    CS -->|claude --settings| CC["Claude Code CLI"]
    U -->|codexx use| TOML["~/.codex/config.toml + auth.json + .env"]
    TOML -->|运行中自动重启| D["codex app-server daemon"]
    D -->|model/list + responses| CX["Codex CLI / App / IDE"]
```

- **精准 TOML 修改：** `codexx` 仅维护 `[model_providers.claudex-*]` 标记块及顶层 `model`、`model_provider`、`model_reasoning_effort`，写入后自动校验其余配置未被改动。
- **Daemon 一致性保障：** 切换、编辑、恢复或回滚时自动重启运行中的 `codex app-server daemon`，避免新加服务商触发 `modelProviderNotConfigured`。
- **凭据与备份安全：** 服务商密钥文件权限锁定 `0600`；覆盖 `auth.json` 前自动备份 ChatGPT OAuth 令牌，可随时 `codexx restore-chatgpt`。
- **透明版本与更新：** `--version` 与 `update` 均展示当前版本、更新时间与远端 GitHub `main` 最新版本，并在全局安装后自动记录更新元数据。

## 参考与常见排障

<details>
<summary>配置文件路径、Native 模式与本地开发</summary>

- **Claude Code 路径：** `~/.claude/settings.json`（全局默认）、`~/.claude/settings.<name>.json`（各服务商）、`~/.config/claudex-cli/current-provider`。
- **Codex 路径：** `~/.codex/config.toml`、`~/.codex/auth.json`、`~/.codex/.env`、`~/.config/claudex-cli/codex-providers/*.json`、`~/.config/claudex-cli/codex-backups/`。
- **安装元数据：** `~/.config/claudex-cli/install-meta.json`（记录版本、commit 与更新时间）。
- **本地开发与测试：**

```bash
git clone https://github.com/guihai24/claudex-cli.git
cd claudex-cli
npm install
npm test
```

</details>

<details>
<summary id="常见排障">常见排障（Top 3）</summary>

1. **新增 Codex 服务商后报错 `modelProviderNotConfigured`：** 执行 `codexx update` 升至 `v0.2.0+` 自动重启 daemon，或手动运行一次 `codex app-server daemon restart`。
2. **Shell 环境变量覆盖当前服务商：** 运行 `claudex doctor` 或 `codexx doctor` 定位冲突的 `ANTHROPIC_*` / `OPENAI_API_KEY` 变量。
3. **需要干净卸载：** 先运行 `codexx revert --yes` 将 `~/.codex/` 恢复到首次使用前快照，再执行 `npm uninstall -g claudex-cli`。

</details>

| 文档 | 用途 |
| :--- | :--- |
| [docs/codexx-spec.md](docs/codexx-spec.md) | Codex 切换架构、原子备份与漂移检测规范 |
| [docs/reliability-hardening-spec.md](docs/reliability-hardening-spec.md) | Native 运行时可靠性与路由策略规范 |
| [docs/product-plan.md](docs/product-plan.md) | 产品范围与里程碑规划 |
| [docs/native-roadmap.md](docs/native-roadmap.md) | Native 模式基准测试与自动调优路线图 |

## 许可证

[MIT](LICENSE)
