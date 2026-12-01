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
  pathToFileURL(path.resolve(__dirname, "../src/generated/prisma/index.js"))
    .href
);

const adapter = new PrismaLibSql({ url: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  await prisma.transformer.deleteMany({});
  await prisma.user.deleteMany({});

  // Create admin user
  const adminPasswordHash = await bcrypt.hash("admin123", 10);
  const admin = await prisma.user.create({
    data: {
      email: "admin@uedcl.co.ug",
      name: "Amina Nakiwala",
      passwordHash: adminPasswordHash,
      role: "ADMIN",
    },
  });

  console.log("✓ Created admin user:", admin.email);

  // Create default user
  const userPasswordHash = await bcrypt.hash("user123", 10);
  const user = await prisma.user.create({
    data: {
      email: "engineer@uedcl.co.ug",
      name: "Daniel Kato",
      passwordHash: userPasswordHash,
      role: "USER",
    },
  });

  console.log("✓ Created user:", user.email);

  const faultProject = await prisma.project.create({
    data: {
      name: "Fault Response",
      description:
        "Trip clearance and feeder restoration across Kampala Metro.",
      ownerId: admin.id,
      members: { create: { userId: admin.id, roleInProject: "owner" } },
    },
  });
  const connectionProject = await prisma.project.create({
    data: {
      name: "New Connections",
      description: "Applications, inspections, and Yaka meter installations.",
      ownerId: user.id,
      members: { create: { userId: user.id, roleInProject: "owner" } },
    },
  });
  const networkProject = await prisma.project.create({
    data: {
      name: "Network Build",
      description:
        "Transformers, poles, wayleaves, and distribution corridors.",
      ownerId: admin.id,
      members: { create: { userId: admin.id, roleInProject: "owner" } },
    },
  });

  await prisma.task.createMany({
    data: [
      {
        title: "Gayaza feeder: complete patrol past Nakwero",
        status: "in_progress",
        priority: "high",
        category: "Fault Response",
        description: "Confirm the open point and replace the damaged jumper.",
        dueDate: new Date("2026-12-03"),
        userId: user.id,
        assignedById: admin.id,
        projectId: faultProject.id,
      },
      {
        title: "Clear stuck Yaka applications in Ntinda",
        status: "todo",
        priority: "high",
        category: "New Connections",
        description: "Assign meters to forty-two paid applications.",
        dueDate: new Date("2026-12-02"),
        userId: user.id,
        assignedById: admin.id,
        projectId: connectionProject.id,
      },
      {
        title: "Inspect Kawempe transformer leak",
        status: "in_progress",
        priority: "med",
        category: "Inspection",
        description:
          "Verify the bushing leak and confirm the replacement option.",
        dueDate: new Date("2026-12-04"),
        userId: admin.id,
        assignedById: admin.id,
        projectId: networkProject.id,
      },
      {
        title: "Review Kakiri wayleave hold",
        status: "todo",
        priority: "med",
        category: "Network Build",
        description: "Coordinate a legal letter before pole-hole work resumes.",
        dueDate: new Date("2026-12-07"),
        userId: admin.id,
        assignedById: user.id,
        projectId: networkProject.id,
      },
      {
        title: "Export November fault log",
        status: "done",
        priority: "low",
        category: "Fault Response",
        description:
          "Compile feeder outage times, causes, and affected customers.",
        dueDate: new Date("2026-12-01"),
        userId: admin.id,
        assignedById: admin.id,
        projectId: faultProject.id,
      },
    ],
  });

  const seededTasks = await prisma.task.findMany({
    select: { id: true, title: true },
  });
  await prisma.taskAssignee.createMany({
    data: seededTasks.map((task) => ({
      taskId: task.id,
      userId:
        task.title.includes("Export") || task.title.includes("Kakiri")
          ? admin.id
          : user.id,
      completed: task.title.includes("Export"),
    })),
  });

  await prisma.transformer.createMany({
    data: [
      {
        serialNumber: "TRF-KMP-2041",
        name: "Kawempe 315 kVA",
        location: "Kawempe Taxi Stage",
        district: "Kampala",
        ratingKva: 315,
        status: "maintenance",
        lastInspectedAt: new Date("2026-11-28"),
      },
      {
        serialNumber: "TRF-NJA-1186",
        name: "Najjera 500 kVA",
        location: "Najjera Road",
        district: "Kira",
        ratingKva: 500,
        status: "active",
        lastInspectedAt: new Date("2026-11-30"),
      },
      {
        serialNumber: "TRF-ENT-0732",
        name: "Namasuba 250 kVA",
        location: "Namasuba Junction",
        district: "Makindye-Ssabagabo",
        ratingKva: 250,
        status: "offline",
        lastInspectedAt: new Date("2026-11-25"),
      },
      {
        serialNumber: "TRF-GAY-0918",
        name: "Gayaza 500 kVA",
        location: "Gayaza Town",
        district: "Wakiso",
        ratingKva: 500,
        status: "active",
        lastInspectedAt: new Date("2026-11-29"),
      },
    ],
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
