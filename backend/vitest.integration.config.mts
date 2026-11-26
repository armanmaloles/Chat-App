import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/.git/**"],
    globalSetup: [
      "tests/integration/database/setup/testDatabase.global.ts",
    ],
    setupFiles: [
      "tests/integration/database/setup/testDatabase.truncate.ts",
    ],
    clearMocks: true,
    fileParallelism: false,
  },
});
