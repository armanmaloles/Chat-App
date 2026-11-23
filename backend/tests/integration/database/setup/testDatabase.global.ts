import {
  startTestDatabase,
  stopTestDatabase,
} from "../helpers/testDatabase";

export default async function globalSetup() {
  await startTestDatabase();

  return async () => {
    await stopTestDatabase();
  };
}
