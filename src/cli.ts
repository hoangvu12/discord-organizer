import { fail } from "./lib/io.ts";

const COMMANDS: Record<string, () => Promise<{ run: (argv: string[]) => Promise<void> }>> = {
  list: () => import("./commands/list.ts"),
  backup: () => import("./commands/backup.ts"),
  apply: () => import("./commands/apply.ts"),
  restore: () => import("./commands/restore.ts"),
};

const USAGE = `discord-organizer — CLI fallback for Discord folder management

Primary interface is the MCP server (\`bun run mcp\`). The CLI is for agents
without MCP support, or for direct shell use.

Commands:
  list      [--out FILE] [--stdout]      Fetch joined guilds (default: guilds.json)
  backup    [--out FILE]                 Snapshot current folder layout (default: backups/<ts>.json)
  apply     [--in FILE] [--dry-run]      Apply a plan.json to your Discord account
  restore   --in FILE [--dry-run]        Restore folders from a backup snapshot

plan.json shape (write this yourself or have an agent write it):
  {
    "folders": [{ "name": "Gaming", "guilds": [{"id":"...","name":"..."}] }],
    "uncategorized": [{ "id":"...", "name":"..." }]
  }

Pipeline (CLI fallback):
  bun run backup
  # write plan.json (agent or by hand)
  bun run apply --dry-run    # review
  bun run apply              # commit
`;

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return;
  }
  const loader = COMMANDS[cmd];
  if (!loader) fail(`unknown command: ${cmd}\n\n${USAGE}`);
  const mod = await loader();
  await mod.run(rest);
}

main().catch((err) => {
  console.error("[organizer] fatal:", err);
  process.exit(1);
});
