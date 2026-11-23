import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: [
      "tests/integration/database/setup/testDatabase.global.ts",
    ],
    setupFiles: [
      "tests/integration/database/setup/testDatabase.truncate.ts",
    ],
    clearMocks: true,
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json"],
      include: ["src/**/*.ts"],
    },
  },
});
