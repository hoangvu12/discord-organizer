import { parseArgs, getString } from "../lib/args.ts";
import { writeJson, log } from "../lib/io.ts";
import { close, login, readCurrentFolders, writeBackup } from "../lib/discord.ts";
import type { Backup } from "../lib/types.ts";

export async function run(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const out = getString(args, "out");

  const session = await login();
  try {
    if (out) {
      const backup: Backup = {
        taken_at: new Date().toISOString(),
        user_tag: session.userTag,
        guild_folders: readCurrentFolders(session.client),
      };
      await writeJson(out, backup);
      log(`backed up ${backup.guild_folders.length} folders to ${out}`);
      return;
    }
    const result = await writeBackup(session, "manual");
    log(`backed up ${result.folder_count} folders to ${result.path}`);
  } finally {
    await close(session.client);
  }
}
