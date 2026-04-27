# discord-organizer — agent guide

A small toolkit that lets an agent organize the user's Discord server sidebar into folders. **The agent does the categorization** (using its own reasoning); this project just exposes Discord operations as MCP tools and a CLI fallback.

Two surfaces, one core:
- **MCP server** (preferred) — persistent Discord login, fast typed tool calls. See `.mcp.json`.
- **CLI** — `bun run <cmd>`, one fresh login per command. Works from any agent's bash tool.

## Setup (one-time, requires the user)

1. `bun install`
2. Copy `.env.example` → `.env` and fill in `DISCORD_TOKEN` (Discord user token; grab via Vencord dev tools or browser DevTools console — treat it like a password)
3. For Claude Code: `.mcp.json` at project root auto-registers the server on next session. Restart Claude Code in this directory.

## MCP tools

| Tool | Purpose |
|---|---|
| `list_guilds` | `{count, guilds: [{id, name}]}` — always call first |
| `read_folders` | Current sidebar layout |
| `inspect_guilds` | Per-guild metadata for categorization: description, member_count, features, channel name list. Channel names are usually a much sharper category signal than guild name alone. |
| `rank_guilds_by_activity` | Each guild with last-read timestamp (ms); 0 = never read. Use this to order folders so frequently-read servers go to the top. |
| `backup_folders` | Manual snapshot (auto-backup also runs before any apply) |
| `list_backups` | Newest-first list of backup files |
| `apply_folders` | Push a proposed layout. Args: `folders: [{name, guild_ids, color?}]`, `dry_run`. Auto-backs up before mutating. Any guild not in a named folder is sent as an anonymous (ungrouped) entry so its sidebar position is preserved. |
| `restore_folders` | Re-apply a backup. Args: `path`, `dry_run`. Also auto-backs up first. |

## CLI commands (fallback)

```bash
bun run list      [--out FILE] [--stdout]    # default: guilds.json
bun run backup    [--out FILE]               # default: backups/<ts>.json
bun run apply     [--in FILE] [--dry-run]    # default in: plan.json
bun run restore   --in FILE [--dry-run]
```

## Canonical pipelines

**MCP (one chat, one session):**
1. `list_guilds` → know what's there
2. `read_folders` → know what they currently have
3. Propose grouping in conversation, get user confirmation
4. `apply_folders { folders, dry_run: true }` → preview
5. User approves → `apply_folders { folders, dry_run: false }`
6. Rollback if needed: `restore_folders { path: <auto-backup-path> }`

**CLI (any agent with bash):**
1. `bun run backup` → snapshot to `backups/<ts>.json`
2. Write `plan.json` (shape below) — agent decides categorization
3. `bun run apply --dry-run` → preview
4. `bun run apply` → commit
5. Rollback: `bun run restore --in backups/<ts>.json`

## File shapes

**`backups/<ts>.json`:**
```json
{
  "taken_at": "2026-04-27T...",
  "user_tag": "user#0",
  "guild_folders": [
    { "name": "Gaming", "id": "...", "color": null, "guild_ids": ["..."] }
  ]
}
```

**`plan.json` (CLI input):**
```json
{
  "folders": [
    { "name": "Gaming", "color": null, "guilds": [{ "id": "...", "name": "..." }] }
  ],
  "uncategorized": [{ "id": "...", "name": "..." }]
}
```

`apply` re-resolves IDs against the user's current guild list (stale entries dropped) and appends anonymous folders for any guild not assigned to a named folder.

## Hard rules for agents

- **Never apply without explicit user approval** of the proposed grouping. This mutates the user's main account.
- **Always show the proposed folders as a readable list before applying.** Don't surprise the user with a layout they haven't seen.
- **Backup is non-negotiable.** MCP `apply_folders` and `restore_folders` auto-backup. CLI users must run `bun run backup` first.
- **Selfbotting risk is real** — Discord ToS forbids automating user accounts. Don't loop, schedule, or rerun these commands without reason. One-shot per user request.
- **`DISCORD_TOKEN` is a password.** Never log it, never paste it into other tools.
