import "dotenv/config";
import { defineConfig } from "prisma/config";

const directUrl = process.env.DIRECT_DATABASE_URL;
if (!directUrl && process.argv.some((argument) => ["migrate", "db", "studio"].includes(argument))) {
  throw new Error("DIRECT_DATABASE_URL is required for Prisma database commands");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // generate/validate do not connect. Never fall back to the runtime pooler.
    url: directUrl,
  },
});
