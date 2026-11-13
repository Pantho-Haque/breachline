import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations, ALLOW_LOCALHOST: "true", PUBLIC_URL: "", MAX_MATCHES_PER_DAY: "2",
            SESSION_SECRET: "test-session-secret-0123456789abcdef", MATCH_TICKET_SECRET: "test-ticket-secret-0123456789abcdef",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  };
});
