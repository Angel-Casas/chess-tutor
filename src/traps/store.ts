import type { TutorDB } from '../db/db';

const KEY = 'trapsLearned';

export async function learnedTraps(db: TutorDB): Promise<Set<string>> {
  return new Set(((await db.settings.get(KEY))?.value as string[] | undefined) ?? []);
}

export async function markTrap(db: TutorDB, id: string): Promise<void> {
  const all = await learnedTraps(db);
  if (all.has(id)) return;
  await db.settings.put({ key: KEY, value: [...all, id] });
}
