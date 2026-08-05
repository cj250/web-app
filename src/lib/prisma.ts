import "dotenv/config";
import { createRequire } from "module";
import type { PrismaClient as PrismaClientType } from "../generated/prisma/index.js";
import { PrismaLibSql } from "@prisma/adapter-libsql";

// The Prisma client generated into src/generated/prisma is CommonJS output
// living outside node_modules. Vite's dev-server SSR module runner tries to
// evaluate everything under src/ as an ES module (because package.json has
// "type": "module"), which breaks on the generated file's raw `exports.*`
// assignments with "ReferenceError: exports is not defined". Loading it
// through Node's real CJS loader via createRequire sidesteps Vite's module
// graph for this one file and avoids that problem.
const require = createRequire(import.meta.url);
const { PrismaClient } = require("../generated/prisma/index.js") as {
  PrismaClient: typeof PrismaClientType;
};

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClientType | undefined;
}

function createClient(): PrismaClientType {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Add it to your .env file (see .env.example).");
  }
  const adapter = new PrismaLibSql({ url });
  return new PrismaClient({ adapter });
}

// Reuse a single client across hot reloads in dev so we don't open a new
// database connection on every file change.
export const prisma: PrismaClientType = globalThis.__prisma ?? createClient();
if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}
