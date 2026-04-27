export interface Guild {
  id: string;
  name: string;
}

export interface PlanFolder {
  name: string;
  color?: number | null;
  guilds: Guild[];
}

export interface Plan {
  generated_at: string;
  model: string;
  folders: PlanFolder[];
  uncategorized: Guild[];
}

export interface BackupFolder {
  name?: string | null;
  id?: string | number | null;
  color?: number | null;
  guild_ids: string[];
}

export interface Backup {
  taken_at: string;
  user_tag: string;
  guild_folders: BackupFolder[];
}
