import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";

import { NextRequest } from "next/server";
import { afterEach, vi } from "vitest";

type WorkspaceSeed = Record<string, string>;

const createdWorkspaces: string[] = [];

export async function createWorkspace(seed: WorkspaceSeed) {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "texforge-test-"));
  createdWorkspaces.push(workspaceRoot);

  await Promise.all(
    Object.entries(seed).map(async ([relativePath, content]) => {
      const fullPath = path.join(workspaceRoot, relativePath);
      await mkdir(path.dirname(fullPath), { recursive: true });
      await writeFile(fullPath, content, "utf8");
    })
  );

  return workspaceRoot;
}

export function setWorkspaceRoot(workspaceRoot: string) {
  process.env.WORKSPACE_DIR = workspaceRoot;
}

export function jsonRequest(
  method: "DELETE" | "PATCH" | "POST",
  url: string,
  body: Record<string, unknown>,
  headers?: Record<string, string>
) {
  return new NextRequest(`http://localhost${url}`, {
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    method,
  });
}

export function getRequest(url: string, headers?: Record<string, string>) {
  return new NextRequest(`http://localhost${url}`, { headers });
}

export function postRequest(url: string, headers?: Record<string, string>) {
  return new NextRequest(`http://localhost${url}`, {
    headers,
    method: "POST",
  });
}

export function multipartRequest(
  method: "POST",
  url: string,
  formData: FormData,
  headers?: Record<string, string>
) {
  return new NextRequest(`http://localhost${url}`, {
    body: formData,
    headers,
    method,
  });
}

export async function importRouteModule<T>(moduleUrl: string | URL) {
  vi.resetModules();

  const cacheBustedUrl = new URL(moduleUrl.toString());
  cacheBustedUrl.searchParams.set("t", Date.now().toString());

  return (await import(cacheBustedUrl.href)) as T;
}

export async function readWorkspaceFile(
  workspaceRoot: string,
  relativePath: string
) {
  return readFile(path.join(workspaceRoot, relativePath), "utf8");
}

afterEach(async () => {
  await Promise.all(
    createdWorkspaces.splice(0).map(async (workspaceRoot) => {
      await rm(workspaceRoot, { force: true, recursive: true });
    })
  );
});
