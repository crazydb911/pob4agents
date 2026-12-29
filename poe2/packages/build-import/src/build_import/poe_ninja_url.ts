// SPDX-License-Identifier: GPL-3.0-only
import { AppError, EXIT_CODES, echoArg, echoUrl, redactSecrets } from "@pob4agents/core";

export type PoeNinjaCharacterRouteKind = "builds" | "profile";

export interface ParsedPoeNinjaCharacterUrl {
  readonly routeKind?: PoeNinjaCharacterRouteKind | undefined;
  readonly leagueSlug: string;
  readonly account: string;
  readonly characterName: string;
  readonly timeMachine?: string | undefined;
  readonly type: string;
}

export const POE_NINJA_POE2_HOST_PATTERN =
  /^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)(?=[/?#]|$)[^\s]*$/i;
export const POE_NINJA_POB_PATTERN =
  /^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/pob\/(?:raw\/)?([A-Za-z0-9._-]+?)\/?(?:[?#].*)?$/i;

const POE_NINJA_BUILDS_ACCOUNT_HASH_RE =
  /(^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/builds\/[^/?#]+\/character\/[^/?#]+)#(\d+\/)/i;
const POE_NINJA_PROFILE_ACCOUNT_HASH_RE =
  /(^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/profile\/[^/?#]+)#(\d+\/)/i;
const POE_NINJA_PROFILE_CODE_ACCOUNT_HASH_RE =
  /(^(?:https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/pob\/(?:raw\/)?|pob2:[/\\]*poeninja[/\\]+)profile[/\\]+code[/\\]+[^/?#\\]+)#(\d+[/\\])/i;
const POE_NINJA_BUILDS_CHAR_PATTERN =
  /^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/builds\/([^/?#]+)\/character\/([^/?#]+)\/([^/?#]+)\/?([?][^#]*)?(?:#.*)?$/i;
const POE_NINJA_PROFILE_CHAR_PATTERN =
  /^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/profile\/([^/?#]+)\/([^/?#]+)\/character\/([^/?#]+)\/?([?][^#]*)?(?:#.*)?$/i;
const POE_NINJA_PROFILE_CODE_URL_PATTERN =
  /^https?:\/\/(?:www\.)?(?:poe\.ninja\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?poe2|poe2\.ninja)\/pob\/(?:raw\/)?profile\/code\/([^/?#]+)\/([^/?#]+)\/([^/?#]+)\/?([?][^#]*)?(?:#.*)?$/i;
const POE_NINJA_PROFILE_CODE_URI_PATTERN =
  /^pob2:[/\\]*poeninja[/\\]+profile[/\\]+code[/\\]+([^/?#\\]+)[/\\]+([^/?#\\]+)[/\\]+([^/?#\\]+)[/\\]*$/i;

function preEncodePoeNinjaDiscriminator(raw: string): string {
  const qIdx = raw.indexOf("?");
  const beforeQuery = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const queryAndTail = qIdx >= 0 ? raw.slice(qIdx) : "";
  const encoded = beforeQuery
    .replace(POE_NINJA_BUILDS_ACCOUNT_HASH_RE, "$1%23$2")
    .replace(POE_NINJA_PROFILE_ACCOUNT_HASH_RE, "$1%23$2")
    .replace(POE_NINJA_PROFILE_CODE_ACCOUNT_HASH_RE, "$1%23$2");
  return `${encoded}${queryAndTail}`;
}

function safeDecodePoeNinjaSegment(rawSegment: string, label: string, rawUrl: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSegment).trim();
  } catch (err) {
    throw new AppError(
      "POE2-IMPORT-ERROR",
      "ImportError",
      `Invalid percent-encoding in poe.ninja character URL ${label} segment ('${echoArg(rawSegment)}').`,
      { exitCode: EXIT_CODES.INVALID_ARGS, cause: err },
    );
  }
  if (
    decoded.length === 0 ||
    /^\.+$/.test(decoded) ||
    decoded.includes("/") ||
    decoded.includes("\\")
  ) {
    throw new AppError(
      "POE2-IMPORT-ERROR",
      "ImportError",
      `Invalid poe.ninja character URL '${echoUrl(redactSecrets(rawUrl))}': invalid ${label} segment.`,
      { exitCode: EXIT_CODES.INVALID_ARGS },
    );
  }
  return decoded;
}

function normalizePoeNinjaAccount(rawAccount: string): string {
  return rawAccount.trim().replace(/#(\d+)$/, "-$1");
}

/**
 * Parse a `poe.ninja/poe2` or `poe2.ninja` character URL in `/builds/<league>/character/<account>/<name>`,
 * `/profile/<account>/<league>/character/<name>`, `/pob/[raw/]profile/code/<account>/<league>/<name>`,
 * or `pob2://poeninja/profile/code/<account>/<league>/<name>` form (with optional site language prefix).
 */
export function parsePoeNinjaCharacterUrl(raw: string): ParsedPoeNinjaCharacterUrl | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const sanitized = preEncodePoeNinjaDiscriminator(trimmed);
  let routeKind: PoeNinjaCharacterRouteKind | undefined;
  let leagueRaw: string | undefined;
  let accountRaw: string | undefined;
  let charRaw: string | undefined;
  let queryRaw: string | undefined;

  const buildsMatch = POE_NINJA_BUILDS_CHAR_PATTERN.exec(sanitized);
  if (
    buildsMatch?.[1] !== undefined &&
    buildsMatch[2] !== undefined &&
    buildsMatch[3] !== undefined
  ) {
    routeKind = "builds";
    leagueRaw = buildsMatch[1];
    accountRaw = buildsMatch[2];
    charRaw = buildsMatch[3];
    queryRaw = buildsMatch[4];
  } else {
    const profileMatch =
      POE_NINJA_PROFILE_CHAR_PATTERN.exec(sanitized) ??
      POE_NINJA_PROFILE_CODE_URL_PATTERN.exec(sanitized) ??
      POE_NINJA_PROFILE_CODE_URI_PATTERN.exec(sanitized);
    if (
      profileMatch?.[1] !== undefined &&
      profileMatch[2] !== undefined &&
      profileMatch[3] !== undefined
    ) {
      routeKind = "profile";
      accountRaw = profileMatch[1];
      leagueRaw = profileMatch[2];
      charRaw = profileMatch[3];
      queryRaw = profileMatch[4];
    }
  }

  if (
    routeKind === undefined ||
    leagueRaw === undefined ||
    accountRaw === undefined ||
    charRaw === undefined
  ) {
    return null;
  }

  const leagueSlug = safeDecodePoeNinjaSegment(leagueRaw, "league", trimmed);
  const account = normalizePoeNinjaAccount(
    safeDecodePoeNinjaSegment(accountRaw, "account", trimmed),
  );
  const characterName = safeDecodePoeNinjaSegment(charRaw, "character", trimmed);

  let timeMachine: string | undefined;
  let type = "exp";
  if (queryRaw !== undefined && queryRaw.length > 1) {
    const params = new URLSearchParams(queryRaw.slice(1));
    const rawTm =
      params.get("timemachine")?.trim() || params.get("timeMachine")?.trim() || undefined;
    if (rawTm !== undefined && rawTm.length > 0) {
      timeMachine = rawTm;
    }
    const rawType = params.get("type")?.trim();
    if (rawType !== undefined && rawType.length > 0) {
      type = rawType;
    }
  }

  return {
    routeKind,
    leagueSlug,
    account,
    characterName,
    ...(timeMachine !== undefined ? { timeMachine } : {}),
    type,
  };
}

export function isPoeNinjaCharacterUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  const sanitized = preEncodePoeNinjaDiscriminator(trimmed);
  return (
    POE_NINJA_BUILDS_CHAR_PATTERN.test(sanitized) ||
    POE_NINJA_PROFILE_CHAR_PATTERN.test(sanitized) ||
    POE_NINJA_PROFILE_CODE_URL_PATTERN.test(sanitized) ||
    POE_NINJA_PROFILE_CODE_URI_PATTERN.test(sanitized)
  );
}
