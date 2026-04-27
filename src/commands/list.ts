import { parseArgs, getString, getBool } from "../lib/args.ts";
import { writeJson, log } from "../lib/io.ts";
import { close, listGuilds, login } from "../lib/discord.ts";

export async function run(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const out = getString(args, "out", "guilds.json")!;
  const toStdout = getBool(args, "stdout");

  const session = await login();
  try {
    const guilds = listGuilds(session.client);
    if (toStdout) {
      console.log(JSON.stringify(guilds, null, 2));
    } else {
      await writeJson(out, guilds);
      log(`wrote ${guilds.length} guilds to ${out}`);
    }
  } finally {
    await close(session.client);
  }
}
