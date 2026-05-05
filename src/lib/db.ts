import Database from "@tauri-apps/plugin-sql";

export interface Screenshot {
  id: number;
  name: string | null;
  file_path: string;
  width: number;
  height: number;
  created_at: string;
}

let dbInstance: Database | null = null;

export async function getDb(): Promise<Database> {
  if (!dbInstance) {
    dbInstance = await Database.load("sqlite:snapvault.db");
  }
  return dbInstance;
}

export async function getScreenshots(): Promise<Screenshot[]> {
  const db = await getDb();
  return db.select<Screenshot[]>(
    "SELECT * FROM screenshots ORDER BY created_at DESC"
  );
}

export async function saveScreenshot(
  name: string | null,
  filePath: string,
  width: number,
  height: number
): Promise<number> {
  const db = await getDb();
  const result = await db.execute(
    "INSERT INTO screenshots (name, file_path, width, height) VALUES ($1, $2, $3, $4)",
    [name, filePath, width, height]
  );
  return Number(result.lastInsertId ?? 0);
}

export async function updateScreenshotName(
  id: number,
  name: string
): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE screenshots SET name = $1 WHERE id = $2", [
    name,
    id,
  ]);
}

export async function deleteScreenshot(id: number): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM screenshots WHERE id = $1", [id]);
}

export async function getScreenshotById(
  id: number
): Promise<Screenshot | null> {
  const db = await getDb();
  const results = await db.select<Screenshot[]>(
    "SELECT * FROM screenshots WHERE id = $1",
    [id]
  );
  return results[0] ?? null;
}
