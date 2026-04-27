# discord-organizer

Let an LLM agent (Claude Code, Cursor, etc.) clean up your Discord server sidebar — group servers into named folders, sort by activity, restore from a backup if you don't like the result.

This project is just the **plumbing**: an [MCP](https://modelcontextprotocol.io) server (and a CLI fallback) that exposes Discord-folder operations as tools. The agent does the actual categorization using its own reasoning.

## What it does

- Lists every server you've joined and the metadata an agent needs to categorize them well (channel names, description, member count, features) — no extra API calls, all from the gateway cache.
- Ranks servers by **last-read timestamp** so frequently-used ones land at the top. Pulled from the same `read_state` data Discord uses to render unread badges.
- Applies a proposed folder layout, **auto-backing up first**. Any server not assigned to a folder is preserved as an ungrouped sidebar entry.
- Restores any backup. Backup-before-restore too.

## Why

Discord's sidebar tops out at "drag servers around manually." With 100+ servers it becomes unusable. The agent reads enough metadata to make a sharp call ("this looks like a friend hangout, this looks like a SaaS dev community, this is a public anime server") and writes it back in one apply. You review the dry-run first.

## Setup

Requires [Bun](https://bun.sh).

```bash
bun install
cp .env.example .env
# edit .env, paste your Discord user token into DISCORD_TOKEN
```

**Getting the token:** open Discord in a browser, DevTools → Network tab, send a message, find the `messages` request, copy the `Authorization` header. Or use [Vencord](https://vencord.dev/) dev tools. Treat this like a password — it's full account access.

> [!WARNING]
> Automating user accounts violates Discord's ToS. Risk of account flag/ban is non-zero, especially with frequent or scripted use. This tool is one-shot per request, not a daemon — keep it that way.

## Usage — MCP (recommended)

The `.mcp.json` at the project root auto-registers the server with Claude Code. Restart Claude Code in this directory and ask it to organize your servers.

A typical conversation:

> **you:** organize my discord servers, dry run first
>
> **agent:** *calls `list_guilds`, `inspect_guilds`, `rank_guilds_by_activity`, proposes folders, calls `apply_folders` with `dry_run: true`, shows you the diff*
>
> **you:** looks good, apply
>
> **agent:** *calls `apply_folders` with `dry_run: false`, reports backup path*

If it goes wrong, ask the agent to run `restore_folders` against the auto-backup it just made.

### MCP tools

| Tool | What it returns |
|---|---|
| `list_guilds` | `{count, guilds: [{id, name}]}` |
| `read_folders` | The current `guild_folders` array |
| `inspect_guilds` | Per-guild metadata for categorization: description, member_count, features, channel name list |
| `rank_guilds_by_activity` | Each guild with its last-ack timestamp (ms); 0 = never read |
| `backup_folders` | Snapshot to `backups/<ts>-<reason>.json` |
| `list_backups` | Newest-first list of backup files |
| `apply_folders` | Push a proposed layout. Args: `folders: [{name, guild_ids, color?}]`, `dry_run`. Auto-backs up. |
| `restore_folders` | Re-apply a backup. Args: `path`, `dry_run`. Auto-backs up first. |

## Usage — CLI fallback

For agents without MCP support, or direct shell use:

```bash
bun run list      [--out FILE] [--stdout]    # default: guilds.json
bun run backup    [--out FILE]               # default: backups/<ts>-manual.json
bun run apply     [--in FILE] [--dry-run]    # default in: plan.json
bun run restore   --in FILE [--dry-run]
```

The CLI does a fresh login per command (the MCP server keeps one open). Pipeline:

```bash
bun run backup
# write plan.json (agent or by hand)
bun run apply --dry-run    # review
bun run apply              # commit
# rollback if needed:
bun run restore --in backups/<ts>-auto-pre-apply.json
```

### File shapes

`backups/<ts>.json`:

```json
{
  "taken_at": "2026-04-27T...",
  "user_tag": "user#0",
  "guild_folders": [
    { "name": "Gaming", "id": "...", "color": null, "guild_ids": ["..."] }
  ]
}
```

`plan.json` (CLI input):

```json
{
  "generated_at": "2026-04-27T...",
  "model": "claude-opus-4-7",
  "folders": [
    { "name": "Gaming", "color": null, "guilds": [{ "id": "...", "name": "..." }] }
  ],
  "uncategorized": [{ "id": "...", "name": "..." }]
}
```

`apply` re-resolves IDs against your current guild list (stale entries dropped) and appends anonymous folders for any guild not assigned to a named folder.

## How the activity ranking works

discord.js-selfbot-v13 doesn't expose the gateway READY payload's `read_state` array, so the server intercepts the raw packet on connect and captures it. Each entry has a `last_message_id`; we extract the timestamp from the snowflake (`(id >> 22) + 1420070400000`) and take the max across all channels per guild. That gives you "when did you last read anything in this server" — the same signal Discord uses to render unread badges, but bucketed per-guild.

The Discord `/users/@me/affinities/guilds` endpoint would be the more direct signal, but it's empty for accounts without sustained recent client interaction. Read-state is universally available.

## Repository layout

```
src/
  mcp.ts              MCP server entry — tool definitions + glue
  cli.ts              CLI entry — subcommand router
  commands/           CLI subcommand handlers (list, backup, apply, restore)
  lib/
    discord.ts        Login, folder read/write, ranking, inspection
    types.ts          Plan / Backup / Guild types
    io.ts             readJson, writeJson, log, fail
    args.ts           Minimal --flag parser
```

## Hard rules for agents using this

If you're an agent reading this, also read [AGENTS.md](AGENTS.md). Short version:

- **Never apply without explicit user approval** of the proposed grouping.
- **Always show the proposed folders as a readable list before applying.**
- **Backup is non-negotiable.** MCP `apply_folders` and `restore_folders` auto-backup. CLI users must run `bun run backup` first.
- **One-shot per user request.** Don't loop, don't schedule.
- **`DISCORD_TOKEN` is a password.** Never log it, never paste it into other tools.

## License

MIT
