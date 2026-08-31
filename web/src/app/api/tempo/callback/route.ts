import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.redirect(new URL('/', req.url));
  }

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  
  if (!code) {
    return NextResponse.redirect(new URL('/?error=missing_code', req.url));
  }

  const clientId = process.env.TEMPO_CLIENT_ID;
  const clientSecret = process.env.TEMPO_CLIENT_SECRET;
  const redirectUri = process.env.TEMPO_REDIRECT_URI || `${url.origin}/api/tempo/callback`;

  if (!clientId || !clientSecret) {
    console.error("Missing Tempo OAuth environment variables (CLIENT_ID or CLIENT_SECRET)");
    return NextResponse.redirect(new URL('/?error=server_config', req.url));
  }

  try {
    // Exchange the authorization code for an access token
    const tokenRes = await fetch("https://api.tempo.io/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code: code,
      }),
    });

    if (!tokenRes.ok) {
      const errorText = await tokenRes.text();
      console.error(`Tempo token exchange error (${tokenRes.status}):`, errorText);
      return NextResponse.redirect(new URL('/?error=token_exchange_failed', req.url));
    }

    const tokenData = await tokenRes.json();
    
    // Calculate expiration time
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);

    // Save tokens to the user in the database
    // Note: We need to find the user by email since session.user.id might not be available depending on NextAuth config
    await prisma.user.update({
      where: { email: session.user.email! },
      data: {
        tempoAccessToken: tokenData.access_token,
        tempoRefreshToken: tokenData.refresh_token,
        tempoTokenExpiresAt: expiresAt,
      },
    });

    // Successfully connected, redirect back to home
    return NextResponse.redirect(new URL('/?tempo_connected=true', req.url));
  } catch (error) {
    console.error("Error during Tempo OAuth callback:", error);
    return NextResponse.redirect(new URL('/?error=oauth_callback_failed', req.url));
  }
}
