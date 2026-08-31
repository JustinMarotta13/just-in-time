import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.email || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ connected: false, error: "Session expired or corrupted." });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { tempoAccessToken: true }
    });

    return NextResponse.json({ 
      connected: !!user?.tempoAccessToken 
    });
  } catch (error) {
    console.error("Error checking Tempo status:", error);
    return NextResponse.json({ connected: false });
  }
}
