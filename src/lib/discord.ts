import { CategoryChannel, Client, type GuildBasedChannel, type GuildChannel } from "discord.js-selfbot-v13";
import path from "node:path";
import { fail, log, timestamp, writeJson } from "./io.ts";
import type { Backup, BackupFolder, Guild } from "./types.ts";

const DISCORD_EPOCH_MS = 1420070400000n;
const FOLDER_ID_BASE = 1_000_000_000_000_000;
const BACKUP_DIR = "backups";

export interface ReadStateEntry {
  id: string;
  last_message_id?: string;
  mention_count?: number;
  last_viewed?: number;
}

export interface SessionClient {
  client: Client;
  userTag: string;
  readState: ReadStateEntry[];
}

export interface GuildInspection {
  id: string;
  name: string;
  description: string | null;
  member_count: number | null;
  features: string[];
  channels: string[];
}

export interface FolderInput {
  name: string;
  guild_ids: string[];
  color?: number | null;
}

interface RawFolder {
  name?: string | null;
  id?: string | number | null;
  color?: number | null;
  guild_ids?: unknown[];
}

export async function login(): Promise<SessionClient> {
  const token = process.env.DISCORD_TOKEN;
  if (!token) fail("DISCORD_TOKEN missing — copy .env.example to .env and fill it in");

  const client = new Client();
  client.on("error", (err) => log("discord client error:", err));

  let readState: ReadStateEntry[] = [];
  // discord.js-selfbot-v13's READY handler discards the top-level read_state field,
  // so intercept the raw gateway packet to capture it.
  client.on("raw", (packet: { t?: string; d?: { read_state?: ReadStateEntry[] | { entries?: ReadStateEntry[] } } }) => {
    if (packet?.t !== "READY") return;
    const rs = packet.d?.read_state;
    if (Array.isArray(rs)) readState = rs;
    else if (rs && Array.isArray(rs.entries)) readState = rs.entries;
  });

  await new Promise<void>((resolve, reject) => {
    client.once("ready", () => resolve());
    client.once("error", reject);
    client.login(token).catch(reject);
  });

  const userTag = client.user?.tag ?? "unknown";
  log(`logged in as ${userTag} (${client.guilds.cache.size} guilds, ${readState.length} read_state entries)`);
  return { client, userTag, readState };
}

export async function close(client: Client): Promise<void> {
  await client.destroy();
}

export function listGuilds(client: Client): Guild[] {
  return client.guilds.cache.map((g) => ({ id: g.id, name: g.name }));
}

export function readCurrentFolders(client: Client): BackupFolder[] {
  const settings = client.settings as unknown as { raw?: { guild_folders?: RawFolder[] } };
  const raw = settings?.raw?.guild_folders ?? [];
  return raw.map((f) => ({
    name: f.name ?? null,
    id: f.id != null ? String(f.id) : null,
    color: f.color ?? null,
    guild_ids: (f.guild_ids ?? []).map((id) => String(id)),
  }));
}

export async function applyFolders(client: Client, folders: BackupFolder[]): Promise<void> {
  await (client.settings as unknown as { edit: (p: { guild_folders: BackupFolder[] }) => Promise<void> })
    .edit({ guild_folders: folders });
}

export function buildApplyPayload(client: Client, folders: FolderInput[]): BackupFolder[] {
  const currentIds = new Set(client.guilds.cache.keys());
  const payload: BackupFolder[] = [];

  folders.forEach((f, i) => {
    const ids = f.guild_ids.filter((id) => currentIds.has(id));
    if (ids.length === 0) return;
    payload.push({
      name: f.name,
      id: String(FOLDER_ID_BASE + i),
      color: f.color ?? null,
      guild_ids: ids,
    });
  });

  const planned = new Set(payload.flatMap((f) => f.guild_ids));
  for (const id of currentIds) {
    if (!planned.has(id)) payload.push({ guild_ids: [id] });
  }
  return payload;
}

export async function writeBackup(session: SessionClient, reason: string): Promise<{ path: string; folder_count: number }> {
  const folders = readCurrentFolders(session.client);
  const filePath = path.join(BACKUP_DIR, `${timestamp()}-${reason}.json`);
  const backup: Backup = {
    taken_at: new Date().toISOString(),
    user_tag: session.userTag,
    guild_folders: folders,
  };
  await writeJson(filePath, backup);
  return { path: filePath, folder_count: folders.length };
}

export function inspectGuilds(client: Client): GuildInspection[] {
  return client.guilds.cache.map((g) => {
    const channels: string[] = [];
    for (const ch of g.channels.cache.values() as IterableIterator<GuildBasedChannel>) {
      if (ch instanceof CategoryChannel || ch.isThread()) continue;
      if (ch.name) channels.push(ch.name);
    }
    return {
      id: g.id,
      name: g.name,
      description: g.description ?? null,
      member_count: g.memberCount ?? null,
      features: g.features.map(String),
      channels,
    };
  });
}

export function rankGuildsByLastAck(
  client: Client,
  readState: ReadStateEntry[],
): Array<{ id: string; name: string; lastAckMs: number }> {
  const guildLastAck = new Map<string, bigint>();
  for (const e of readState) {
    if (!e.last_message_id) continue;
    const channel = client.channels.cache.get(e.id);
    const gid = (channel as GuildChannel | undefined)?.guildId;
    if (!gid) continue;
    const id = BigInt(e.last_message_id);
    const cur = guildLastAck.get(gid) ?? 0n;
    if (id > cur) guildLastAck.set(gid, id);
  }
  return client.guilds.cache
    .map((g) => {
      const last = guildLastAck.get(g.id) ?? 0n;
      const ts = last > 0n ? Number((last >> 22n) + DISCORD_EPOCH_MS) : 0;
      return { id: g.id, name: g.name, lastAckMs: ts };
    })
    .sort((a, b) => b.lastAckMs - a.lastAckMs);
}

export { BACKUP_DIR };
