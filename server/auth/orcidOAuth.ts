import { randomUUID } from "node:crypto";
import { loadAllDatasets, loadAllProjects, persistIngestionTransaction } from "../db.js";
import { fetchOrcidCorpus, mapOrcidWorksToCanonical } from "../orcid_importer.js";
import { toBibliometricDocument } from "../parsers/canonical.js";

export function isOrcidOAuthConfigured(): boolean {
  return Boolean((process.env.ORCID_CLIENT_ID || "").trim() && (process.env.ORCID_CLIENT_SECRET || "").trim());
}

export function getOrcidBaseUrl(): string {
  return process.env.ORCID_SANDBOX === "true" ? "https://sandbox.orcid.org" : "https://orcid.org";
}

export function getOrcidRedirectUri(): string {
  const explicit = (process.env.ORCID_REDIRECT_URI || "").trim();
  if (explicit) return explicit;
  const publicUrl = (process.env.SCIAI_PUBLIC_URL || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (publicUrl) return `${publicUrl}/api/auth/orcid/callback`;
  const port = process.env.PORT || "3000";
  return `http://localhost:${port}/api/auth/orcid/callback`;
}

export function buildOrcidAuthorizeUrl(state: string): string {
  const clientId = (process.env.ORCID_CLIENT_ID || "").trim();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "/authenticate",
    redirect_uri: getOrcidRedirectUri(),
    state,
  });
  return `${getOrcidBaseUrl()}/oauth/authorize?${params.toString()}`;
}

export async function exchangeOrcidCode(code: string): Promise<{ orcid: string; name: string; accessToken: string }> {
  const clientId = (process.env.ORCID_CLIENT_ID || "").trim();
  const clientSecret = (process.env.ORCID_CLIENT_SECRET || "").trim();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: getOrcidRedirectUri(),
  });

  const res = await fetch(`${getOrcidBaseUrl()}/oauth/token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || !data.orcid) {
    throw new Error(String(data.error_description || data.error || "ORCID token exchange failed."));
  }

  return {
    orcid: String(data.orcid),
    name: String(data.name || data.orcid),
    accessToken: String(data.access_token || ""),
  };
}

export async function autoBuildOrcidCorpus(orcid: string, owner?: { userId?: string; organizationId?: string }): Promise<{ datasetId: string; count: number } | null> {
  try {
    const projects = loadAllProjects();
    const project = projects[0];
    if (!project) return null;

    const existing = loadAllDatasets().find((d) => (d.name || "").includes(orcid) && (!owner?.userId || d.owner_user_id === owner.userId));
    if (existing) {
      return { datasetId: existing.id, count: 0 };
    }

    const profile = await fetchOrcidCorpus(orcid, { enrichOpenAlex: true });
    if (!profile.works || profile.works.length === 0) return null;

    const canonicalDocs = mapOrcidWorksToCanonical(profile, profile.works);
    const bibDocs = canonicalDocs.map(toBibliometricDocument);
    const datasetId = `dataset-orcid-${orcid}-${randomUUID().slice(0, 8)}`;
    const versionId = `version-orcid-${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    persistIngestionTransaction({
      items: [
        {
          dataset: {
            id: datasetId,
            project_id: project.id,
            organization_id: owner?.organizationId || "org-default",
            owner_user_id: owner?.userId,
            visibility: "private",
            name: `ORCID Corpus — ${profile.name || orcid} (${orcid})`,
            source: "ORCID",
            database_type: "orcid",
            record_count: bibDocs.length,
            status: "available",
            latest_version_id: versionId,
            created_at: now,
          },
          version: {
            id: versionId,
            dataset_id: datasetId,
            version: 1,
            version_number: 1,
            record_count: bibDocs.length,
            document_count: bibDocs.length,
            status: "ready",
            created_at: now,
          },
          documents: bibDocs,
        },
      ],
    });

    return { datasetId, count: bibDocs.length };
  } catch (err) {
    console.warn("[ORCID Auto-Corpus] Background sync skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}