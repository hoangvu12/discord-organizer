import { parseArgs, getString, getBool } from "../lib/args.ts";
import { readJson, log, fail } from "../lib/io.ts";
import { applyFolders, buildApplyPayload, close, login, readCurrentFolders } from "../lib/discord.ts";
import type { Plan } from "../lib/types.ts";

export async function run(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const inFile = getString(args, "in", "plan.json")!;
  const dryRun = getBool(args, "dry-run");

  const plan = await readJson<Plan>(inFile);
  log(`loaded plan: ${plan.folders.length} folders, ${plan.uncategorized.length} uncategorized (model: ${plan.model})`);

  const session = await login();
  try {
    const payload = buildApplyPayload(
      session.client,
      plan.folders.map((f) => ({ name: f.name, guild_ids: f.guilds.map((g) => g.id), color: f.color })),
    );

    const before = readCurrentFolders(session.client);
    log(`current: ${before.length} folders → planned: ${payload.length} entries (${payload.filter((f) => f.name).length} named)`);

    if (dryRun) {
      log("DRY RUN — no changes applied. Re-run without --dry-run to apply.");
      console.log(JSON.stringify({ before, after: payload }, null, 2));
      return;
    }

    await applyFolders(session.client, payload);
    log("applied successfully");
  } catch (e) {
    fail(`apply failed: ${(e as Error).message}`);
  } finally {
    await close(session.client);
  }
}
