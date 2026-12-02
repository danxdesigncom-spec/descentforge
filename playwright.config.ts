import { defineConfig } from "@playwright/test";

// Runs the acceptance checklist against the local preview store.
// `npm run test:e2e` builds nothing: run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  use: { baseURL: "http://localhost:3101" },
  webServer: {
    command: "rm -f .data/e2e-db.json && LOCAL_DB_PATH=.data/e2e-db.json DATA_BACKEND=local GATE_IP_LIMIT=100 npx next start -p 3101",
    url: "http://localhost:3101",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
