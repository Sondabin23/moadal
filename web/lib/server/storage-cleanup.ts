import { and, asc, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { storageDeletions } from "@/db/schema";
import { imageStorage } from "./storage";

type Database = ReturnType<typeof getDb>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Transaction;

const BATCH_SIZE = 500;
const MAX_ATTEMPTS = 12;

function unique(paths: string[]): string[] {
  return [...new Set(paths.filter(Boolean))];
}

function batches<T>(items: T[], size = BATCH_SIZE): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

/**
 * Record object paths to delete. Call it inside the transaction that removes the
 * photo rows: if the request dies before Storage answers, the queue still holds them.
 */
export async function queueStorageDeletion(executor: Executor, paths: string[], now = Date.now()): Promise<void> {
  for (const batch of batches(unique(paths))) {
    await executor.insert(storageDeletions)
      .values(batch.map(path => ({ path, createdAt: now, attempts: 0, nextAttemptAt: now })))
      .onConflictDoNothing();
  }
}

/** Delete queued objects now; a failed batch stays queued with a growing delay. */
export async function purgeStoredObjects(paths: string[], db: Database = getDb(), now = Date.now()): Promise<{ deleted: number; failed: number }> {
  let deleted = 0;
  let failed = 0;
  for (const batch of batches(unique(paths))) {
    try {
      await imageStorage.deleteMany(batch);
      await db.delete(storageDeletions).where(inArray(storageDeletions.path, batch));
      deleted += batch.length;
    } catch (error) {
      failed += batch.length;
      console.error("Photo storage cleanup failed; queued for retry", { count: batch.length, reason: error instanceof Error ? error.message : "unknown" });
      // Back off 5 min, 10 min, 20 min ... capped at one day.
      await db.update(storageDeletions).set({
        attempts: sql`${storageDeletions.attempts} + 1`,
        nextAttemptAt: sql`${now} + least(86400000, 300000 * power(2, ${storageDeletions.attempts}))::bigint`,
      }).where(inArray(storageDeletions.path, batch)).catch(() => undefined);
    }
  }
  return { deleted, failed };
}

/** Scheduled retry of objects whose earlier deletion failed or never ran. */
export async function retryStorageDeletions(now = Date.now(), db: Database = getDb(), limit = 2000): Promise<{ deleted: number; failed: number; pending: number }> {
  const due = await db.select({ path: storageDeletions.path }).from(storageDeletions)
    .where(and(lte(storageDeletions.nextAttemptAt, now), lte(storageDeletions.attempts, MAX_ATTEMPTS)))
    .orderBy(asc(storageDeletions.nextAttemptAt))
    .limit(limit);
  const result = await purgeStoredObjects(due.map(row => row.path), db, now);
  const [{ pending }] = await db.select({ pending: sql<number>`count(*)::int` }).from(storageDeletions);
  return { ...result, pending };
}
