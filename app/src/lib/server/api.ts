import { NextRequest, NextResponse } from "next/server";

type ErrorBody = {
  code: string;
  error: string;
  ok: false;
};

export class RouteError extends Error {
  code: string;
  status: number;

  constructor(message: string, options?: { code?: string; status?: number }) {
    super(message);
    this.name = "RouteError";
    this.code = options?.code ?? "ROUTE_ERROR";
    this.status = options?.status ?? 400;
  }
}

export function jsonError(
  message: string,
  options?: { code?: string; status?: number }
): NextResponse<ErrorBody> {
  return NextResponse.json(
    {
      code: options?.code ?? "ROUTE_ERROR",
      error: message,
      ok: false,
    },
    { status: options?.status ?? 400 }
  );
}

export function handleRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof RouteError) {
    return jsonError(error.message, {
      code: error.code,
      status: error.status,
    });
  }

  return jsonError(fallbackMessage, {
    code: "INTERNAL_ERROR",
    status: 500,
  });
}

export async function parseJsonBody(request: NextRequest) {
  try {
    const body = (await request.json()) as unknown;

    if (!isRecord(body)) {
      throw new RouteError("Request body must be a JSON object.", {
        code: "INVALID_BODY",
        status: 400,
      });
    }

    return body;
  } catch (error) {
    if (error instanceof RouteError) {
      throw error;
    }

    throw new RouteError("Request body must be valid JSON.", {
      code: "INVALID_JSON",
      status: 400,
    });
  }
}

export async function parseOptionalJsonBody(request: NextRequest) {
  try {
    const rawBody = await request.text();

    if (rawBody.trim().length === 0) {
      return {} as Record<string, unknown>;
    }

    const body = JSON.parse(rawBody) as unknown;

    if (!isRecord(body)) {
      throw new RouteError("Request body must be a JSON object.", {
        code: "INVALID_BODY",
        status: 400,
      });
    }

    return body;
  } catch (error) {
    if (error instanceof RouteError) {
      throw error;
    }

    throw new RouteError("Request body must be valid JSON.", {
      code: "INVALID_JSON",
      status: 400,
    });
  }
}

export function readOptionalString(
  body: Record<string, unknown>,
  key: string
): string | undefined {
  const value = body[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new RouteError(`${key} must be a string.`, {
      code: "INVALID_FIELD",
      status: 400,
    });
  }

  return value;
}

export function readLiteral<T extends string>(
  body: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback?: T
): T {
  const value = body[key];

  if (value === undefined && fallback !== undefined) {
    return fallback;
  }

  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new RouteError(
      `${key} must be one of: ${allowed.join(", ")}.`,
      {
        code: "INVALID_FIELD",
        status: 400,
      }
    );
  }

  return value as T;
}

export function requireString(
  body: Record<string, unknown>,
  key: string
): string {
  const value = readOptionalString(body, key);

  if (value === undefined) {
    throw new RouteError(`${key} is required.`, {
      code: "MISSING_FIELD",
      status: 400,
    });
  }

  return value;
}

export function mapFsError(
  error: unknown,
  fallbackMessage: string
): RouteError {
  if (error instanceof RouteError) {
    return error;
  }

  if (isNodeError(error)) {
    switch (error.code) {
      case "EEXIST":
        return new RouteError("That destination already exists.", {
          code: "PATH_EXISTS",
          status: 409,
        });
      case "ENOENT":
        return new RouteError("That workspace path does not exist.", {
          code: "PATH_NOT_FOUND",
          status: 404,
        });
      case "EISDIR":
        return new RouteError("Expected a file but found a directory.", {
          code: "EXPECTED_FILE",
          status: 409,
        });
      case "ENOTDIR":
        return new RouteError("Expected a directory but found a file.", {
          code: "EXPECTED_DIRECTORY",
          status: 409,
        });
      case "ENOTEMPTY":
        return new RouteError("That directory is not empty.", {
          code: "DIRECTORY_NOT_EMPTY",
          status: 409,
        });
      case "EPERM":
      case "EACCES":
        return new RouteError("Access to that workspace path was denied.", {
          code: "ACCESS_DENIED",
          status: 403,
        });
      default:
        break;
    }
  }

  return new RouteError(fallbackMessage, {
    code: "FILESYSTEM_ERROR",
    status: 500,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeError(error: unknown): error is Error & { code?: string } {
  return typeof error === "object" && error !== null && "code" in error;
}
