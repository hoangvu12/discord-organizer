import fs from "node:fs/promises";
import path from "node:path";

export async function readJson<T>(filePath: string): Promise<T> {
  const raw = await fs.readFile(filePath, "utf-8");
  return JSON.parse(raw) as T;
}

export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

export function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function log(...parts: unknown[]): void {
  console.error("[organizer]", ...parts);
}

export function fail(message: string, code = 1): never {
  console.error("[organizer] error:", message);
  process.exit(code);
}
