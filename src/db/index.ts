import { drizzle } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import path from "node:path";
import * as schema from "./schema";

const globalForDb = globalThis as typeof globalThis & {
  __miptLocalDatabase?: PGlite;
};
const client = globalForDb.__miptLocalDatabase ?? new PGlite(
  process.env.NEXT_PHASE === "phase-production-build" ? undefined
    : process.env.MIPT_DATA_DIR ?? path.join(process.cwd(), "data", "database")
);
globalForDb.__miptLocalDatabase = client;
export const db = drizzle(client, { schema });
