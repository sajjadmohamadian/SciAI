import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

describe("Multi-Tenant Organization Isolation Suite", { concurrency: false }, () => {
  const originalEnv = { ...process.env };
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let database: typeof import("../server/db.js");

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sciai-mt-"));
    const dbPath = path.join(tempDir, "mt.db");
    process.env.NODE_ENV = "test";
    process.env.SCIAI_DB_PATH = dbPath;
    process.env.SCIAI_USER_AUTH_ENABLED = "true";
    process.env.SCIAI_DEV_AUTH_BYPASS = "false";
    process.env.HOST = "127.0.0.1";

    database = await import("../server/db.js");
    database.initDb(dbPath);
    const { createUser, createOrganization } = await import("../server/auth/service.js");

    const orgA = createOrganization({ id: "org-univ-a", name: "University A", slug: "univ-a" });
    const orgB = createOrganization({ id: "org-univ-b", name: "University B", slug: "univ-b" });

    await createUser({ email: "admin-a@univa.edu", password: "Strong-Password-UnivA!1", role: "admin", organizationId: orgA.id });
    await createUser({ email: "admin-b@univb.edu", password: "Strong-Password-UnivB!1", role: "admin", organizationId: orgB.id });

    database.upsertDataset({
      id: "ds-org-a-1",
      project_id: "3e0b5e1f-a2bc-4937-a4f6-9f47d8960a96",
      organization_id: orgA.id,
      name: "Confidential Univ A Corpus",
      source: "Scopus",
      record_count: 10,
      status: "available",
      created_at: new Date().toISOString(),
    });

    database.upsertDataset({
      id: "ds-org-b-1",
      project_id: "3e0b5e1f-a2bc-4937-a4f6-9f47d8960a96",
      organization_id: orgB.id,
      name: "Confidential Univ B Corpus",
      source: "WoS",
      record_count: 12,
      status: "available",
      created_at: new Date().toISOString(),
    });

    database.closeDb();

    const { app } = await import("../server.ts");
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.APP_URL = baseUrl;
  });

  after(async () => {
    server?.closeAllConnections?.();
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
    database?.closeDb();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    process.env = { ...originalEnv };
  });

  async function loginAs(email: string, password: string) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("sciai_session="))!.split(";", 1)[0];
    const body = await res.json();
    return { cookie, csrf: body.csrf_token as string, user: body.user };
  }

  test("Users in Org A cannot list, read, or delete datasets belonging to Org B", async () => {
    const sessionA = await loginAs("admin-a@univa.edu", "Strong-Password-UnivA!1");
    assert.equal(sessionA.user.organization_id, "org-univ-a");

    // 1. Listing datasets returns ONLY Org A datasets
    const listRes = await fetch(`${baseUrl}/api/datasets`, {
      headers: { Cookie: sessionA.cookie },
    });
    assert.equal(listRes.status, 200);
    const datasets = (await listRes.json()) as Array<{ id: string }>;
    assert(datasets.some((d) => d.id === "ds-org-a-1"), "Org A must see its own dataset");
    assert(!datasets.some((d) => d.id === "ds-org-b-1"), "Org A must NOT see Org B dataset");

    // 2. Direct read of Org B dataset returns 404 (no existence leak)
    const getRes = await fetch(`${baseUrl}/api/datasets/ds-org-b-1`, {
      headers: { Cookie: sessionA.cookie },
    });
    assert.equal(getRes.status, 404);

    // 3. Cross-tenant deletion attempt is blocked with 404
    const delRes = await fetch(`${baseUrl}/api/datasets/ds-org-b-1`, {
      method: "DELETE",
      headers: { Cookie: sessionA.cookie, "X-CSRF-Token": sessionA.csrf },
    });
    assert.equal(delRes.status, 404);

    // 4. Listing admin users returns ONLY Org A users
    const usersRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Cookie: sessionA.cookie },
    });
    assert.equal(usersRes.status, 200);
    const usersBody = await usersRes.json();
    assert.equal(usersBody.users.length, 1);
    assert.equal(usersBody.users[0].email, "admin-a@univa.edu");
  });
});