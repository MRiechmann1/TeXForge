import { chmod, mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

import { WORKSPACE_ROOT } from "@/lib/server/workspace";

const INTERNAL_WORKSPACE_DIRECTORY = ".texforge";
const SECRETS_FILE = "secrets.json";

type ProjectSecretsEntry = {
  zoteroApiKey?: string | null;
};

type SecretsStore = {
  projects: Record<string, ProjectSecretsEntry>;
  schemaVersion: 1;
};

function getSecretsFilePath() {
  return path.join(WORKSPACE_ROOT, INTERNAL_WORKSPACE_DIRECTORY, SECRETS_FILE);
}

function normalizeProjectKey(workspaceRoot: string) {
  const relative = path.relative(WORKSPACE_ROOT, workspaceRoot);

  if (!relative || relative === ".") {
    return "__root__";
  }

  return relative.replaceAll("\\", "/");
}

async function readSecretsStore(): Promise<SecretsStore> {
  try {
    const raw = await readFile(getSecretsFilePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<SecretsStore>;

    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.projects &&
      typeof parsed.projects === "object" &&
      !Array.isArray(parsed.projects)
    ) {
      return {
        projects: parsed.projects as Record<string, ProjectSecretsEntry>,
        schemaVersion: 1,
      };
    }
  } catch {}

  return {
    projects: {},
    schemaVersion: 1,
  };
}

async function writeSecretsStore(store: SecretsStore) {
  const filePath = getSecretsFilePath();
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(store, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });

  try {
    await chmod(filePath, 0o600);
  } catch {}
}

export async function readProjectZoteroApiKey(
  workspaceRoot: string
): Promise<string | null> {
  const store = await readSecretsStore();
  const key = normalizeProjectKey(workspaceRoot);
  const value = store.projects[key]?.zoteroApiKey;

  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }

  return null;
}

export async function writeProjectZoteroApiKey(
  workspaceRoot: string,
  apiKey: string | null
) {
  const store = await readSecretsStore();
  const key = normalizeProjectKey(workspaceRoot);
  const normalizedValue =
    typeof apiKey === "string" && apiKey.trim().length > 0 ? apiKey.trim() : null;

  if (normalizedValue) {
    store.projects[key] = {
      ...store.projects[key],
      zoteroApiKey: normalizedValue,
    };
  } else if (store.projects[key]) {
    delete store.projects[key].zoteroApiKey;

    if (Object.keys(store.projects[key]).length === 0) {
      delete store.projects[key];
    }
  }

  await writeSecretsStore(store);
}

export async function migrateProjectSecretsKey(
  currentWorkspaceRoot: string,
  nextWorkspaceRoot: string
) {
  const store = await readSecretsStore();
  const currentKey = normalizeProjectKey(currentWorkspaceRoot);
  const nextKey = normalizeProjectKey(nextWorkspaceRoot);

  if (currentKey === nextKey || !(currentKey in store.projects)) {
    return;
  }

  store.projects[nextKey] = store.projects[currentKey];
  delete store.projects[currentKey];
  await writeSecretsStore(store);
}

export async function deleteProjectSecrets(workspaceRoot: string) {
  const store = await readSecretsStore();
  const key = normalizeProjectKey(workspaceRoot);

  if (!(key in store.projects)) {
    return;
  }

  delete store.projects[key];
  await writeSecretsStore(store);
}
