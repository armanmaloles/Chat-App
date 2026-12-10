import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { ENV } from "../config/env";

const databaseUrl = process.env.DATABASE_URL ?? ENV.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set in environment variables");
}

const dbConnectionString = (() => {
  const connectionString = databaseUrl;

  if (process.env.NODE_ENV === "test") {
    return connectionString;
  }

  if (/uselibpqcompat=/i.test(connectionString)) {
    return connectionString;
  }

  if (/[?&]sslmode=/i.test(connectionString)) {
    return connectionString;
  }

  return connectionString.includes("?")
    ? `${connectionString}&uselibpqcompat=true&sslmode=require`
    : `${connectionString}?uselibpqcompat=true&sslmode=require`;
})();

const pool = new Pool({
  connectionString: dbConnectionString,

  // Optional settings
  max: 20, // Maximum number of connections
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

// Fires whenever a new database connection is established
pool.on("connect", () => {
  console.log("🟢 PostgreSQL Connected");
});

// Fires whenever the pool encounters an error
pool.on("error", (err) => {
  console.error("🔴 PostgreSQL Pool Error:", err);
});

// Initialize Drizzle ORM
export const db = drizzle(pool, {
  schema,
});

export { pool };

export const closeDatabasePool = async () => {
  await pool.end();
};