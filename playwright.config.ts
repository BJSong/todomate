import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:3218",
    viewport: { width: 1180, height: 820 },
  },
  webServer: {
    command:
      "NEXT_OUTPUT_DIR=.next-e2e npm run build && NEXT_OUTPUT_DIR=.next-e2e npm run start -- --hostname 127.0.0.1 --port 3218",
    url: "http://127.0.0.1:3218",
    reuseExistingServer: false,
  },
});
