import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Security: the service-role Supabase client bypasses Row Level Security. Only server
  // integrations and jobs (webhooks, queues) may import it; pages, components and actions may not.
  {
    files: ["src/**/*.{ts,tsx}"],
    // src/server/ai/wallet.ts: only the server may start and settle AI requests (token counts).
    ignores: ["src/server/integrations/**", "src/server/jobs/**", "src/app/api/webhooks/**", "src/server/auth/invite-signup.ts", "src/server/ai/wallet.ts", "src/server/ai/actions/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@/server/db/admin", message: "The service-role client bypasses RLS. Use createUserClient(), or move this code to src/server/jobs or src/server/integrations." }],
          // Also catch relative paths (../db/admin, ./admin) to the same file.
          patterns: [{ group: ["**/db/admin", "./admin", "@/server/db/admin.*"], message: "The service-role client bypasses RLS. Use createUserClient(), or move this code to src/server/jobs or src/server/integrations." }],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
