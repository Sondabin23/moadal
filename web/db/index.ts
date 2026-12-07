import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { supabaseRootCa } from "../lib/server/supabase-root-ca";
import * as schema from "./schema";

function connectDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for the server database connection.");
  }

  // node-postgres gives sslmode in the URL precedence over its ssl options.
  // Use the supplied CA and retain hostname and certificate verification.
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.delete("sslmode");

  // One connection per warm serverless instance. Supabase's transaction pooler
  // handles the wider connection pool; node-postgres does not pipeline queries.
  const pool = new Pool({
    connectionString: databaseUrl.toString(),
    max: 1,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
    ssl: { ca: supabaseRootCa, rejectUnauthorized: true },
  });
  return drizzle({ client: pool, schema });
}

let database: ReturnType<typeof connectDb> | undefined;

export function getDb() {
  return database ??= connectDb();
}
