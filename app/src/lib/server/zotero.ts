import { RouteError } from "@/lib/server/api";
import type { TexforgeZoteroConfig } from "@/lib/project/config";
import type {
  ZoteroRemoteCollection,
  ZoteroRemoteItem,
  ZoteroRemoteLibrary,
} from "@/lib/workspace/types";

const ZOTERO_API_BASE_URL = "https://api.zotero.org";
const ZOTERO_API_VERSION = "3";
const ZOTERO_REQUEST_TIMEOUT_MS = 15000;

type ZoteroKeyInfo = {
  access?: {
    user?: {
      library?: boolean;
    };
  };
  userID?: number | string;
};

type ZoteroApiRecord = Record<string, unknown>;

export async function discoverZoteroLibraries(config: TexforgeZoteroConfig) {
  const apiKey = requireZoteroApiKey(config);
  const keyInfo = await fetchZoteroJson<ZoteroKeyInfo>(`/keys/${apiKey}`, apiKey);
  const userId =
    typeof keyInfo.userID === "number" || typeof keyInfo.userID === "string"
      ? String(keyInfo.userID)
      : null;

  if (!userId) {
    throw new RouteError("The Zotero API key did not return a usable user library.", {
      code: "ZOTERO_INVALID_KEY",
      status: 400,
    });
  }

  const libraries: ZoteroRemoteLibrary[] = [];

  if (keyInfo.access?.user?.library !== false) {
    libraries.push({
      id: userId,
      label: config.libraryLabel?.trim() || "My Zotero Library",
      type: "user",
    });
  }

  const groups = await fetchZoteroJson<unknown[]>(`/users/${userId}/groups`, apiKey, {
    limit: "100",
  }).catch(() => []);

  groups.forEach((group) => {
    const data = getNestedRecord(group, "data");
    const id = data && (typeof data.id === "number" || typeof data.id === "string")
      ? String(data.id)
      : typeof (group as ZoteroApiRecord).id === "number" ||
          typeof (group as ZoteroApiRecord).id === "string"
        ? String((group as ZoteroApiRecord).id)
        : null;
    const label =
      (data && typeof data.name === "string" ? data.name : null) ??
      (typeof (group as ZoteroApiRecord).name === "string"
        ? ((group as ZoteroApiRecord).name as string)
        : null);

    if (!id || !label) {
      return;
    }

    libraries.push({
      id,
      label,
      type: "group",
    });
  });

  return dedupeLibraries(libraries);
}

export async function fetchZoteroCollections(config: TexforgeZoteroConfig) {
  const apiKey = requireZoteroApiKey(config);
  const prefix = createLibraryPrefix(config);
  const collections = await fetchZoteroJson<unknown[]>(
    `${prefix}/collections`,
    apiKey,
    { limit: "100" }
  );

  return collections
    .map((entry) => parseCollection(entry))
    .filter((entry): entry is ZoteroRemoteCollection => entry !== null)
    .sort((left, right) => left.label.localeCompare(right.label));
}

export async function fetchZoteroItems(
  config: TexforgeZoteroConfig,
  options?: { collectionKey?: string | null; limit?: number; query?: string | null }
) {
  const apiKey = requireZoteroApiKey(config);
  const prefix = createLibraryPrefix(config);
  const relativePath = options?.collectionKey
    ? `${prefix}/collections/${encodeURIComponent(options.collectionKey)}/items/top`
    : `${prefix}/items/top`;
  const items = await fetchZoteroJson<unknown[]>(
    relativePath,
    apiKey,
    {
      include: "bib,data",
      limit: String(options?.limit ?? 8),
      ...(options?.query && options.query.trim().length > 0
        ? {
            q: options.query.trim(),
            qmode: "everything",
          }
        : {}),
    }
  );

  return items
    .map((entry) => parseRemoteItem(entry))
    .filter((entry): entry is ZoteroRemoteItem => entry !== null);
}

export async function fetchZoteroItemBibtex(
  config: TexforgeZoteroConfig,
  itemKey: string
) {
  const normalizedItemKey = itemKey.trim();

  if (!normalizedItemKey) {
    throw new RouteError("A Zotero item key is required.", {
      code: "ZOTERO_ITEM_KEY_REQUIRED",
      status: 400,
    });
  }

  const apiKey = requireZoteroApiKey(config);
  const prefix = createLibraryPrefix(config);
  return fetchZoteroText(
    `${prefix}/items/${encodeURIComponent(normalizedItemKey)}`,
    apiKey,
    {
      format: "bibtex",
    }
  );
}

function requireZoteroApiKey(config: TexforgeZoteroConfig) {
  if (!config.apiKey) {
    throw new RouteError("Configure a Zotero API key before using live sync.", {
      code: "ZOTERO_API_KEY_REQUIRED",
      status: 400,
    });
  }

  return config.apiKey;
}

function createLibraryPrefix(config: TexforgeZoteroConfig) {
  if (!config.libraryId) {
    throw new RouteError("Select a Zotero library before using live sync.", {
      code: "ZOTERO_LIBRARY_REQUIRED",
      status: 400,
    });
  }

  return config.libraryType === "group"
    ? `/groups/${config.libraryId}`
    : `/users/${config.libraryId}`;
}

async function fetchZoteroJson<T>(
  relativePath: string,
  apiKey: string,
  params?: Record<string, string>
) {
  const requestUrl = new URL(`${ZOTERO_API_BASE_URL}${relativePath}`);
  requestUrl.searchParams.set("format", "json");

  Object.entries(params ?? {}).forEach(([key, value]) => {
    requestUrl.searchParams.set(key, value);
  });

  let response: Response;

  try {
    response = await fetch(requestUrl, {
      headers: {
        "Zotero-API-Key": apiKey,
        "Zotero-API-Version": ZOTERO_API_VERSION,
      },
      signal: AbortSignal.timeout(ZOTERO_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RouteError("The Zotero API request timed out.", {
        code: "ZOTERO_TIMEOUT",
        status: 504,
      });
    }

    throw new RouteError("Unable to contact the Zotero API.", {
      code: "ZOTERO_REQUEST_FAILED",
      status: 502,
    });
  }

  if (!response.ok) {
    throw mapZoteroError(response.status);
  }

  return (await response.json()) as T;
}

async function fetchZoteroText(
  relativePath: string,
  apiKey: string,
  params?: Record<string, string>
) {
  const requestUrl = new URL(`${ZOTERO_API_BASE_URL}${relativePath}`);

  Object.entries(params ?? {}).forEach(([key, value]) => {
    requestUrl.searchParams.set(key, value);
  });

  let response: Response;

  try {
    response = await fetch(requestUrl, {
      headers: {
        "Zotero-API-Key": apiKey,
        "Zotero-API-Version": ZOTERO_API_VERSION,
      },
      signal: AbortSignal.timeout(ZOTERO_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RouteError("The Zotero API request timed out.", {
        code: "ZOTERO_TIMEOUT",
        status: 504,
      });
    }

    throw new RouteError("Unable to contact the Zotero API.", {
      code: "ZOTERO_REQUEST_FAILED",
      status: 502,
    });
  }

  if (!response.ok) {
    throw mapZoteroError(response.status);
  }

  return response.text();
}

function mapZoteroError(status: number) {
  switch (status) {
    case 403:
      return new RouteError("Zotero rejected the API key or library access.", {
        code: "ZOTERO_FORBIDDEN",
        status,
      });
    case 404:
      return new RouteError("The requested Zotero library resource was not found.", {
        code: "ZOTERO_NOT_FOUND",
        status,
      });
    case 429:
      return new RouteError("Zotero rate-limited the request. Try again shortly.", {
        code: "ZOTERO_RATE_LIMITED",
        status,
      });
    default:
      return new RouteError("Unable to contact the Zotero API.", {
        code: "ZOTERO_REQUEST_FAILED",
        status: status >= 400 && status < 600 ? status : 502,
      });
  }
}

function getNestedRecord(value: unknown, key: string) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const nestedValue = (value as ZoteroApiRecord)[key];
  return typeof nestedValue === "object" && nestedValue !== null && !Array.isArray(nestedValue)
    ? (nestedValue as ZoteroApiRecord)
    : null;
}

function parseCollection(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as ZoteroApiRecord;
  const data = getNestedRecord(value, "data") ?? record;
  const key =
    typeof record.key === "string"
      ? record.key
      : typeof data.key === "string"
        ? data.key
        : null;
  const label =
    typeof data.name === "string"
      ? data.name
      : typeof record.name === "string"
        ? record.name
        : null;

  if (!key || !label) {
    return null;
  }

  return {
    itemCount: typeof data.numItems === "number" ? data.numItems : null,
    key,
    label,
    parentKey:
      typeof data.parentCollection === "string" ? data.parentCollection : null,
  } satisfies ZoteroRemoteCollection;
}

function parseRemoteItem(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as ZoteroApiRecord;
  const data = getNestedRecord(value, "data") ?? record;
  const creators = Array.isArray(data.creators) ? data.creators : [];
  const tags = Array.isArray(data.tags) ? data.tags : [];
  const key =
    typeof data.key === "string"
      ? data.key
      : typeof record.key === "string"
        ? record.key
        : null;

  if (!key) {
    return null;
  }

  return {
    abstractNote:
      typeof data.abstractNote === "string" ? data.abstractNote : null,
    authors: creators
      .map((creator) => parseCreatorName(creator))
      .filter((creator): creator is string => Boolean(creator)),
    containerTitle:
      readFirstString(data, [
        "publicationTitle",
        "bookTitle",
        "proceedingsTitle",
        "seriesTitle",
      ]) ?? null,
    citationKey:
      typeof data.citationKey === "string" && data.citationKey.trim().length > 0
        ? data.citationKey.trim()
        : key,
    date: typeof data.date === "string" ? data.date : null,
    doi: typeof data.DOI === "string" ? data.DOI : null,
    formattedReference:
      typeof record.bib === "string"
        ? stripHtml(record.bib)
        : typeof data.bib === "string"
          ? stripHtml(data.bib)
          : null,
    isbn: typeof data.ISBN === "string" ? data.ISBN : null,
    issue: typeof data.issue === "string" ? data.issue : null,
    itemKey: key,
    itemType:
      typeof data.itemType === "string" ? data.itemType : "item",
    pages: typeof data.pages === "string" ? data.pages : null,
    place:
      readFirstString(data, ["place", "location"]) ?? null,
    publication:
      readFirstString(data, [
        "publicationTitle",
        "bookTitle",
        "publisher",
        "series",
        "proceedingsTitle",
      ]) ?? null,
    publisher: typeof data.publisher === "string" ? data.publisher : null,
    tags: tags
      .map((tag) => {
        if (typeof tag === "string") {
          return tag;
        }

        if (
          typeof tag === "object" &&
          tag !== null &&
          typeof (tag as ZoteroApiRecord).tag === "string"
        ) {
          return (tag as ZoteroApiRecord).tag as string;
        }

        return null;
      })
      .filter((tag): tag is string => Boolean(tag)),
    title: typeof data.title === "string" ? data.title : null,
    url: typeof data.url === "string" ? data.url : null,
    volume: typeof data.volume === "string" ? data.volume : null,
    year: parseYear(
      typeof data.date === "string" ? data.date : null
    ),
  } satisfies ZoteroRemoteItem;
}

function parseCreatorName(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const creator = value as ZoteroApiRecord;
  const fullName =
    typeof creator.name === "string"
      ? creator.name
      : [creator.firstName, creator.lastName]
          .filter((part): part is string => typeof part === "string" && part.length > 0)
          .join(" ");

  return fullName.trim() || null;
}

function readFirstString(record: ZoteroApiRecord, keys: string[]) {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }

  return null;
}

function parseYear(value: string | null) {
  if (!value) {
    return null;
  }

  const match = value.match(/\b\d{4}\b/);
  return match?.[0] ?? value;
}

function stripHtml(value: string) {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function dedupeLibraries(libraries: ZoteroRemoteLibrary[]) {
  const seen = new Set<string>();

  return libraries.filter((library) => {
    const key = `${library.type}:${library.id}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}
