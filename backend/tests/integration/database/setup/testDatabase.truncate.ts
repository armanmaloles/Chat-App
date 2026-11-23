import { beforeEach } from "vitest";
import {
  startTestDatabase,
  truncateTestDatabase,
} from "../helpers/testDatabase";

beforeEach(async () => {
  await startTestDatabase();
  await truncateTestDatabase();
});
