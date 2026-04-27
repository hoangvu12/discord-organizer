import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import path from "node:path";
import fs from "node:fs/promises";
import {
  BACKUP_DIR,
  applyFolders,
  buildApplyPayload,
  close,
  inspectGuilds,
  listGuilds,
  login,
  rankGuildsByLastAck,
  readCurrentFolders,
  writeBackup,
  type SessionClient,
} from "./lib/discord.ts";
import { readJson, log } from "./lib/io.ts";
import type { Backup } from "./lib/types.ts";

let session: SessionClient | null = null;
let loginInFlight: Promise<SessionClient> | null = null;

async function getSession(): Promise<SessionClient> {
  if (session) return session;
  if (loginInFlight) return loginInFlight;
  loginInFlight = (async () => {
    try {
      session = await login();
      return session;
    } finally {
      loginInFlight = null;
    }
  })();
  return loginInFlight;
}

function ok(data: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] };
}

function err(message: string): { content: Array<{ type: "text"; text: string }>; isError: true } {
  return { content: [{ type: "text", text: `error: ${message}` }], isError: true };
}

const server = new McpServer({ name: "discord-organizer", version: "0.1.0" });

server.tool(
  "list_guilds",
  "Fetch all Discord guilds (servers) the user has joined. Returns array of {id, name}. Always call this first to know which guilds exist.",
  {},
  async () => {
    const s = await getSession();
    const guilds = listGuilds(s.client);
    return ok({ count: guilds.length, guilds });
  },
);

server.tool(
  "read_folders",
  "Read the user's current sidebar folder layout. Returns the active guild_folders array.",
  {},
  async () => {
    const s = await getSession();
    const folders = readCurrentFolders(s.client);
    return ok({ count: folders.length, folders });
  },
);

server.tool(
  "backup_folders",
  "Snapshot the current folder layout to disk. Returns the file path. Call this before any apply_folders if not relying on auto-backup.",
  { reason: z.string().optional().describe("Short label for the backup filename (e.g. 'pre-organize')") },
  async ({ reason }) => {
    const s = await getSession();
    return ok(await writeBackup(s, reason ?? "manual"));
  },
);

server.tool(
  "list_backups",
  "List available backup files in the backups/ directory, newest first.",
  {},
  async () => {
    try {
      const entries = await fs.readdir(BACKUP_DIR);
      const files = entries.filter((f) => f.endsWith(".json")).sort().reverse();
      return ok({ count: files.length, backups: files.map((f) => path.join(BACKUP_DIR, f)) });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return ok({ count: 0, backups: [] });
      return err(`could not list backups: ${(e as Error).message}`);
    }
  },
);

server.tool(
  "apply_folders",
  "Apply a proposed folder layout to the user's Discord account. Auto-creates a backup before mutating. Pass dry_run=true first to preview the diff. Any current guild not in 'folders' is preserved as an anonymous (ungrouped) sidebar entry.",
  {
    folders: z
      .array(
        z.object({
          name: z.string().describe("Folder display name"),
          guild_ids: z.array(z.string()).describe("IDs of guilds in this folder"),
          color: z.number().nullable().optional().describe("Optional folder color (integer)"),
        }),
      )
      .describe("Named folders to create. Order matters — first folder appears first in sidebar."),
    dry_run: z.boolean().default(false).describe("If true, return the diff without mutating Discord."),
  },
  async ({ folders, dry_run }) => {
    const s = await getSession();
    const payload = buildApplyPayload(s.client, folders);
    const before = readCurrentFolders(s.client);

    if (dry_run) {
      return ok({
        dry_run: true,
        before: { folder_count: before.length, named_count: before.filter((f) => f.name).length },
        after: {
          folder_count: payload.length,
          named_count: payload.filter((f) => f.name).length,
          named_folders: payload
            .filter((f) => f.name)
            .map((f) => ({ name: f.name, guild_count: f.guild_ids.length })),
        },
        full_payload: payload,
      });
    }

    const backup = await writeBackup(s, "auto-pre-apply");
    try {
      await applyFolders(s.client, payload);
    } catch (e) {
      return err(`apply failed: ${(e as Error).message} (backup at ${backup.path})`);
    }
    return ok({
      applied: true,
      backup_path: backup.path,
      named_folders: payload.filter((f) => f.name).length,
      total_entries: payload.length,
    });
  },
);

server.tool(
  "inspect_guilds",
  "Return per-guild metadata for categorization: id, name, description, member_count, features (COMMUNITY/PARTNERED/NSFW/etc.), and channel name list. All from the cached gateway data — no extra API calls. Channel names are usually a much sharper category signal than guild name alone.",
  {},
  async () => {
    const s = await getSession();
    const inspected = inspectGuilds(s.client);
    return ok({ count: inspected.length, guilds: inspected });
  },
);

server.tool(
  "rank_guilds_by_activity",
  "Rank guilds by when you last read a message in any of their channels (uses the gateway READY read_state — the same data Discord's client uses to render unread badges). Returns each guild with its last ack timestamp (ms since epoch); 0 = never read. Use this to order folders so frequently-read servers go to the top.",
  {},
  async () => {
    const s = await getSession();
    const ranked = rankGuildsByLastAck(s.client, s.readState);
    return ok({
      count: ranked.length,
      acked_count: ranked.filter((r) => r.lastAckMs > 0).length,
      read_state_entries: s.readState.length,
      ranked,
    });
  },
);

server.tool(
  "restore_folders",
  "Re-apply folder layout from a backup file. Pass dry_run=true to preview.",
  {
    path: z.string().describe("Path to a backup JSON file (use list_backups to find one)"),
    dry_run: z.boolean().default(false),
  },
  async ({ path: backupPath, dry_run }) => {
    let backup: Backup;
    try {
      backup = await readJson<Backup>(backupPath);
    } catch (e) {
      return err(`could not read backup: ${(e as Error).message}`);
    }
    if (dry_run) {
      return ok({
        dry_run: true,
        backup_taken_at: backup.taken_at,
        user_tag: backup.user_tag,
        folder_count: backup.guild_folders.length,
        named_count: backup.guild_folders.filter((f) => f.name).length,
      });
    }
    const s = await getSession();
    const safety = await writeBackup(s, "auto-pre-restore");
    try {
      await applyFolders(s.client, backup.guild_folders);
    } catch (e) {
      return err(`restore failed: ${(e as Error).message} (safety backup at ${safety.path})`);
    }
    return ok({ restored: true, from: backupPath, safety_backup: safety.path });
  },
);

async function shutdown(): Promise<void> {
  if (session) await close(session.client);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const transport = new StdioServerTransport();
await server.connect(transport);
log("MCP server ready (stdio). Discord login deferred until first tool call.");
