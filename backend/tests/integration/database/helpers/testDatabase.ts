import { PostgreSqlContainer, StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { pushSchema } from "drizzle-kit/api";
import * as schema from "../../../../src/db/schema";

export type TestDatabase = {
  pool: Pool;
  db: NodePgDatabase<typeof schema>;
  container?: StartedPostgreSqlContainer;
  connectionUri: string;
};

let testDatabase: TestDatabase | undefined;

export async function startTestDatabase(): Promise<TestDatabase> {
  if (testDatabase) {
    return testDatabase;
  }

  const inheritedUri = process.env.TEST_DATABASE_URL;
  if (inheritedUri) {
    const pool = new Pool({ connectionString: inheritedUri, max: 10 });
    const db = drizzle(pool, { schema });
    testDatabase = {
      pool,
      db,
      connectionUri: inheritedUri,
    };
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = inheritedUri;
    return testDatabase;
  }

  let container: StartedPostgreSqlContainer;
  try {
    container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("chat_app_test")
      .withUsername("chat_app_test")
      .withPassword("chat_app_test")
      .start();
  } catch (error) {
    throw new Error(
      "Failed to start the Testcontainers PostgreSQL database. Ensure Docker Desktop is running and Docker is accessible.",
      { cause: error },
    );
  }

  const pool = new Pool({
    connectionString: container.getConnectionUri(),
    max: 10,
  });

  const db = drizzle(pool, { schema });

  try {
    const schemaResult = await pushSchema(
      schema,
      db as unknown as Parameters<typeof pushSchema>[1],
    );
    if (schemaResult.hasDataLoss) {
      throw new Error("Test database schema push reported potential data loss");
    }
    await schemaResult.apply();
  } catch (error) {
    await pool.end();
    await container.stop();
    throw new Error("Failed to initialize the Testcontainers database schema", {
      cause: error,
    });
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.TEST_DATABASE_URL = container.getConnectionUri();

  testDatabase = {
    pool,
    db,
    container,
    connectionUri: container.getConnectionUri(),
  };

  return testDatabase;
}

export async function truncateTestDatabase(): Promise<void> {
  if (!testDatabase) {
    throw new Error("Test database has not been started");
  }

  await testDatabase.pool.query(
    'TRUNCATE TABLE "messages", "conversation_members", "conversations", "users" RESTART IDENTITY CASCADE',
  );
}

export async function stopTestDatabase(): Promise<void> {
  if (!testDatabase) {
    return;
  }

  const currentDatabase = testDatabase;
  testDatabase = undefined;

  try {
    await currentDatabase.pool.end();
  } finally {
    if (currentDatabase.container) {
      await currentDatabase.container.stop();
    }
  }
}
