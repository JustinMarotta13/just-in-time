import prisma from "@/lib/prisma";

type TempoTokenUser = {
  id: string;
  tempoAccessToken: string | null;
  tempoRefreshToken: string | null;
  tempoTokenExpiresAt: Date | null;
};

export type TempoAccountOption = {
  id: number;
  key: string;
  name: string;
};

function isTokenExpired(expiresAt: Date | null): boolean {
  if (!expiresAt) return false;
  return new Date() > expiresAt;
}

async function refreshTempoAccessToken(user: TempoTokenUser, origin: string): Promise<string | null> {
  if (!user.tempoRefreshToken) return null;

  const clientId = process.env.TEMPO_CLIENT_ID;
  const clientSecret = process.env.TEMPO_CLIENT_SECRET;
  const redirectUri = process.env.TEMPO_REDIRECT_URI || `${origin}/api/tempo/callback`;
  if (!clientId || !clientSecret) return null;

  const refreshRes = await fetch("https://api.tempo.io/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      refresh_token: user.tempoRefreshToken,
    }),
  });

  if (!refreshRes.ok) return null;

  const refreshData = await refreshRes.json();
  const expiresAt = new Date();
  expiresAt.setSeconds(expiresAt.getSeconds() + refreshData.expires_in);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      tempoAccessToken: refreshData.access_token,
      tempoRefreshToken: refreshData.refresh_token,
      tempoTokenExpiresAt: expiresAt,
    },
  });

  return refreshData.access_token as string;
}

export async function getValidTempoAccessToken(
  user: TempoTokenUser,
  origin: string
): Promise<string | null> {
  if (!user.tempoAccessToken) return null;
  if (!isTokenExpired(user.tempoTokenExpiresAt)) return user.tempoAccessToken;
  return refreshTempoAccessToken(user, origin);
}

type TempoAccountsPage = {
  results?: Array<{ id: number; key: string; name: string; status?: string }>;
  metadata?: { next?: string };
};

export async function listTempoAccountsForProject(
  accessToken: string,
  projectKey: string
): Promise<TempoAccountOption[]> {
  const accounts: TempoAccountOption[] = [];
  let url: string | undefined =
    `https://api.tempo.io/4/accounts?projectKey=${encodeURIComponent(projectKey)}&limit=50`;

  while (url) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Failed to list Tempo accounts (${res.status}): ${errorText}`);
    }
    const data = (await res.json()) as TempoAccountsPage;
    for (const account of data.results || []) {
      if (account.status && account.status !== "OPEN") continue;
      accounts.push({ id: account.id, key: account.key, name: account.name });
    }
    url = data.metadata?.next;
  }

  return accounts.sort((a, b) => a.name.localeCompare(b.name));
}
