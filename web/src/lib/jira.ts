const JIRA_GATEWAY = "https://api.atlassian.com/ex/jira";

export function getJiraSiteDomain(): string {
  const domain = process.env.JIRA_DOMAIN;
  if (!domain) {
    throw new Error("JIRA_DOMAIN must be configured");
  }
  return domain;
}

export function isJiraConfigured(): boolean {
  const email = process.env.JIRA_EMAIL;
  const apiToken = process.env.JIRA_API_TOKEN;
  const cloudId = process.env.JIRA_CLOUD_ID;
  const domain = process.env.JIRA_DOMAIN;
  return Boolean(email && apiToken && (cloudId || domain));
}

export async function resolveJiraCloudId(): Promise<string> {
  const cloudId = process.env.JIRA_CLOUD_ID;
  if (cloudId) {
    return cloudId;
  }

  const domain = process.env.JIRA_DOMAIN;
  if (!domain) {
    throw new Error("JIRA_CLOUD_ID or JIRA_DOMAIN must be configured");
  }

  const res = await fetch(`https://${domain}/_edge/tenant_info`);
  if (!res.ok) {
    throw new Error(`Failed to fetch Jira tenant info: ${res.status}`);
  }

  const data = (await res.json()) as { cloudId?: string };
  if (!data.cloudId) {
    throw new Error("Jira tenant info did not include cloudId");
  }

  return data.cloudId;
}

/** Scoped API tokens require the Atlassian gateway, not the site URL. */
export async function getJiraRestBaseUrl(): Promise<string> {
  const cloudId = await resolveJiraCloudId();
  return `${JIRA_GATEWAY}/${cloudId}/rest/api/3`;
}

export function getJiraBasicAuthHeader(): string {
  const email = process.env.JIRA_EMAIL;
  const apiToken = process.env.JIRA_API_TOKEN;

  if (!email || !apiToken) {
    throw new Error("JIRA_EMAIL or JIRA_API_TOKEN not configured");
  }

  const authString = Buffer.from(`${email}:${apiToken}`).toString("base64");
  return `Basic ${authString}`;
}

type JiraSearchPage = {
  issues?: unknown[];
  isLast?: boolean;
  nextPageToken?: string;
};

/** Paginates the Jira `/search/jql` endpoint until all matching issues are loaded. */
export async function searchJiraIssues(jql: string, fields: string[]): Promise<unknown[]> {
  const jiraBaseUrl = await getJiraRestBaseUrl();
  const auth = getJiraBasicAuthHeader();
  const maxResultsPerPage = 100;
  const allIssues: unknown[] = [];
  let nextPageToken: string | undefined;

  while (true) {
    const body: Record<string, unknown> = {
      jql,
      fields,
      maxResults: maxResultsPerPage,
    };
    if (nextPageToken) {
      body.nextPageToken = nextPageToken;
    }

    const res = await fetch(`${jiraBaseUrl}/search/jql`, {
      method: "POST",
      headers: {
        Authorization: auth,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Jira search failed (${res.status}): ${errorText}`);
    }

    const data = (await res.json()) as JiraSearchPage;
    if (data.issues) {
      allIssues.push(...data.issues);
    }

    if (data.isLast || !data.nextPageToken) {
      break;
    }
    nextPageToken = data.nextPageToken;
  }

  return allIssues;
}

/** Company-managed field ids from IM-819 (ignore duplicate unused custom fields). */
export const JIRA_CREATE_FIELDS = {
  acceptanceCriteria: "customfield_10043",
  tempoAccount: "customfield_10030",
  epicLink: "customfield_10014",
} as const;

type JiraJsonInit = RequestInit & { body?: string };

async function jiraFetch(path: string, init?: JiraJsonInit): Promise<Response> {
  const base = await getJiraRestBaseUrl();
  const headers: Record<string, string> = {
    Authorization: getJiraBasicAuthHeader(),
    Accept: "application/json",
  };
  if (init?.body) {
    headers["Content-Type"] = "application/json";
  }
  return fetch(`${base}${path}`, { ...init, headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) } });
}

export function plainTextToAdf(text: string) {
  const lines = text.split("\n");
  return {
    type: "doc" as const,
    version: 1,
    content: lines.map((line) => ({
      type: "paragraph" as const,
      content: line.length === 0 ? [] : [{ type: "text" as const, text: line }],
    })),
  };
}

export type JiraProjectOption = {
  id: string;
  key: string;
  name: string;
};

export async function listJiraProjects(): Promise<JiraProjectOption[]> {
  const res = await jiraFetch("/project");
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to list Jira projects (${res.status}): ${errorText}`);
  }
  const data = (await res.json()) as JiraProjectOption[];
  return data
    .map((p) => ({ id: p.id, key: p.key, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type JiraComponentOption = {
  id: string;
  name: string;
};

export async function listProjectComponents(projectKey: string): Promise<JiraComponentOption[]> {
  const res = await jiraFetch(`/project/${encodeURIComponent(projectKey)}/components`);
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to list components (${res.status}): ${errorText}`);
  }
  const data = (await res.json()) as JiraComponentOption[];
  return data.map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
}

export type JiraParentOption = {
  id: string;
  key: string;
  summary: string;
  issueType: string;
  isEpic: boolean;
};

type ParentSearchIssue = {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    issuetype?: { name?: string };
  };
};

export async function listProjectParentTickets(projectKey: string): Promise<JiraParentOption[]> {
  const escapedKey = projectKey.replaceAll('"', "");
  const jql = `project = "${escapedKey}" AND issuetype = Epic ORDER BY updated DESC`;
  const res = await jiraFetch("/search/jql", {
    method: "POST",
    body: JSON.stringify({
      jql,
      fields: ["summary", "issuetype", "key"],
      maxResults: 100,
    }),
  });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to list parent tickets (${res.status}): ${errorText}`);
  }
  const data = (await res.json()) as { issues?: ParentSearchIssue[] };
  return (data.issues || []).map((issue) => {
    const issueType = issue.fields?.issuetype?.name || "Epic";
    return {
      id: issue.id,
      key: issue.key,
      summary: issue.fields?.summary || issue.key,
      issueType,
      isEpic: issueType.toLowerCase() === "epic",
    };
  });
}

export type CreateJiraIssueInput = {
  projectKey: string;
  parentKey?: string;
  parentIsEpic?: boolean;
  summary: string;
  description?: string;
  acceptanceCriteria?: string;
  dueDate?: string;
  tempoAccountId?: number;
  componentId?: string;
  originalEstimate?: string;
};

type JiraMyself = { accountId?: string };

function buildCreateIssueFields(input: CreateJiraIssueInput, assigneeAccountId?: string): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    project: { key: input.projectKey },
    issuetype: { name: "Task" },
    summary: input.summary,
    priority: { name: "Medium" },
  };

  if (assigneeAccountId) {
    fields.assignee = { id: assigneeAccountId };
  }

  const descriptionText = input.description?.trim() || input.summary;
  fields.description = plainTextToAdf(descriptionText);

  if (input.parentKey) {
    fields.parent = { key: input.parentKey };
    if (input.parentIsEpic) {
      fields[JIRA_CREATE_FIELDS.epicLink] = input.parentKey;
    }
  }

  const ac = input.acceptanceCriteria?.trim();
  if (ac) {
    fields[JIRA_CREATE_FIELDS.acceptanceCriteria] = plainTextToAdf(ac);
  }

  if (input.dueDate) {
    fields.duedate = input.dueDate;
  }

  if (input.tempoAccountId != null) {
    fields[JIRA_CREATE_FIELDS.tempoAccount] = { id: input.tempoAccountId };
  }

  if (input.componentId) {
    fields.components = [{ id: input.componentId }];
  }

  if (input.originalEstimate) {
    fields.timetracking = { originalEstimate: input.originalEstimate };
  }

  return fields;
}

export type CreatedJiraIssue = {
  id: string;
  key: string;
  fields?: { summary?: string };
};

export async function createJiraIssue(input: CreateJiraIssueInput): Promise<CreatedJiraIssue> {
  const myselfRes = await jiraFetch("/myself");
  let assigneeAccountId: string | undefined;
  if (myselfRes.ok) {
    const myself = (await myselfRes.json()) as JiraMyself;
    assigneeAccountId = myself.accountId;
  }

  const res = await jiraFetch("/issue", {
    method: "POST",
    body: JSON.stringify({ fields: buildCreateIssueFields(input, assigneeAccountId) }),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to create Jira issue (${res.status}): ${errorText}`);
  }

  const created = (await res.json()) as CreatedJiraIssue;
  return {
    id: created.id,
    key: created.key,
    fields: { summary: input.summary },
  };
}
