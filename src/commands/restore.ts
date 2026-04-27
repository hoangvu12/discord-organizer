import { parseArgs, getString, getBool } from "../lib/args.ts";
import { readJson, log, fail } from "../lib/io.ts";
import { login, close, applyFolders } from "../lib/discord.ts";
import type { Backup } from "../lib/types.ts";

export async function run(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const inFile = getString(args, "in");
  const dryRun = getBool(args, "dry-run");
  if (!inFile) fail("--in <backup-file> required");

  const backup = await readJson<Backup>(inFile!);
  log(`loaded backup from ${backup.taken_at} (user: ${backup.user_tag}, ${backup.guild_folders.length} folders)`);

  const session = await login();
  try {
    if (dryRun) {
      log("DRY RUN — no changes applied.");
      console.log(JSON.stringify(backup.guild_folders, null, 2));
      return;
    }
    await applyFolders(session.client, backup.guild_folders);
    log("restored successfully");
  } catch (err) {
    fail(`restore failed: ${(err as Error).message}`);
  } finally {
    await close(session.client);
  }
}
