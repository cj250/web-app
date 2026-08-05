import "dotenv/config";
import bcrypt from "bcrypt";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import Prisma client from generated location. pathToFileURL is required
// here so this works on Windows too -- a raw resolved path like
// "C:\Users\..." is not a valid URL for Node's dynamic import().
const { PrismaClient } = await import(
  pathToFileURL(path.resolve(__dirname, "../src/generated/prisma/index.js")).href
);

const adapter = new PrismaLibSql({ url: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  // Clear existing users
  await prisma.user.deleteMany({});

  // Create admin user
  const adminPasswordHash = await bcrypt.hash("admin123", 10);
  const admin = await prisma.user.create({
    data: {
      email: "admin@tasks.app",
      name: "Admin User",
      passwordHash: adminPasswordHash,
      role: "ADMIN",
    },
  });

  console.log("✓ Created admin user:", admin.email);

  // Create default user
  const userPasswordHash = await bcrypt.hash("user123", 10);
  const user = await prisma.user.create({
    data: {
      email: "user@tasks.app",
      name: "Default User",
      passwordHash: userPasswordHash,
      role: "USER",
    },
  });

  console.log("✓ Created user:", user.email);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
