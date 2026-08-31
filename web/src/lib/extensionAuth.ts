import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

const LOCAL_ADMIN_EMAIL = "admin@local";

export const extensionCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
};

async function findOrCreateLocalAdmin() {
  const existing = await prisma.user.findUnique({
    where: { email: LOCAL_ADMIN_EMAIL },
  });
  if (existing) return existing;

  return prisma.user.create({
    data: {
      email: LOCAL_ADMIN_EMAIL,
      name: "Admin",
    },
  });
}

export async function resolveExtensionOrSessionUser(req: Request) {
  const apiKey = req.headers.get("x-api-key");
  const expectedApiKey = process.env.EXTENSION_API_KEY;

  if (apiKey && expectedApiKey && apiKey === expectedApiKey) {
    return findOrCreateLocalAdmin();
  }

  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id === "undefined") {
    return null;
  }

  return prisma.user.findUnique({
    where: { id: session.user.id },
  });
}
