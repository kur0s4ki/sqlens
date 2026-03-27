import dotenv from "dotenv";
import path from "path";
import { z } from "zod";

// Load .env from monorepo root (two levels up from packages/api)
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
// Also try cwd/.env for production (when running directly in packages/api)
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_KEY: z.string().min(1),
  CLAUDE_API_KEY: z.string().min(1),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error("Invalid environment variables:", result.error.format());
    process.exit(1);
  }
  return result.data;
}

export const env = loadEnv();
