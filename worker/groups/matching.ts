/**
 * Which HIMMIH community groups fit a member — the exact one first.
 *
 * Groups are "<people> em <country>": "Angolanos em Portugal" is the group of Angolans living in
 * Portugal. The database links every group to the members' origin (community_groups.origin_country_code,
 * "AO") and to the country it is in (host_country_code, "PT"; NULL for "Angolanos no Exterior",
 * which has no single country). A member whose nationality is Angola and whose destination is
 * Portugal gets that exact group before anything else; then the destination's other groups
 * (Brasileiros em Portugal is still "in your destination"), then the nationality's worldwide
 * group, then the nationality's groups elsewhere.
 *
 * Every reason is a code the page translates, never prose from a model. Pure: no I/O, shared by
 * the Panfilo.ai tool and the dashboard's quick action, tested without a database.
 */
import { matchDestinationCountry } from "../../src/lib/communityGeo";
import { foldWords } from "../jobs/matching";

export interface MatchableGroup {
  id: string;
  name: string;
  /** ISO code of the members' origin; null when the group has none ("Comunidade Global"). */
  origin_country_code: string | null;
  /**
   * ISO code of the country the group is in; null when it has no single country ("no Exterior");
   * undefined for a row from before the link, where the name decides (the platform's own rule).
   */
  host_country_code?: string | null;
  members: number | null;
}

export interface GroupMatchProfile {
  /** The member's nationality or origin, ISO; null when unknown. */
  originCode: string | null;
  /** The member's destination, ISO; null when unknown. */
  destinationCode: string | null;
  /** Words the member typed ("angolanos"), folded; a group must match them by name to count. */
  queryWords?: readonly string[];
}

export type GroupMatchReason = "exact_match" | "destination_match" | "origin_match" | "worldwide" | "name_match";

export interface GroupMatch {
  group: MatchableGroup;
  /** The group's origin and host as resolved (host from the link, or from the name for an unlinked row). */
  origin: string | null;
  host: string | null;
  score: number;
  reasons: GroupMatchReason[];
  /** The member's own nationality in the member's own destination. */
  exact: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^[A-Z]{2}$/;
const MEMBERS_TIEBREAK_CAP = 5_000;

function iso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return ISO.test(code) ? code : null;
}

/** A cached community_groups row → the shape the ranking reads; null when it is not a group. */
export function toMatchableGroup(row: Record<string, unknown>): MatchableGroup | null {
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  const name = typeof row.name === "string" ? row.name.trim().slice(0, 120) : "";
  if (!name) return null;
  const members = [row.members_count, row.member_count]
    .map((value) => (typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN))
    .find((value) => Number.isFinite(value) && value >= 0);
  return {
    id: row.id,
    name,
    // The explicit link, else the legacy lower-case country_code that the link was made from.
    origin_country_code: iso(row.origin_country_code) ?? iso(row.country_code),
    // Present on the row (a code, or null for "no single country") → the link decides; absent → the name will.
    host_country_code: "host_country_code" in row ? iso(row.host_country_code) : undefined,
    members: members === undefined ? null : Math.trunc(members),
  };
}

/** Where the group is, by the platform's rule: the link when the row carries it, else the name. */
export function groupHost(group: MatchableGroup): string | null {
  return matchDestinationCountry(group.name, group.host_country_code)?.key ?? null;
}

function nameMatches(group: MatchableGroup, queryWords: readonly string[]): boolean {
  const words = queryWords.filter((word) => word.length >= 3);
  if (words.length === 0) return false;
  const nameWords = foldWords(group.name);
  // "angolano" finds "Angolanos"; "portugal" finds "Portugal".
  return words.every((word) => nameWords.some((candidate) => candidate.startsWith(word)));
}

function scoreGroup(group: MatchableGroup, profile: GroupMatchProfile): GroupMatch | null {
  const origin = group.origin_country_code;
  const host = groupHost(group);
  const reasons: GroupMatchReason[] = [];
  let score = 0;
  const originMatch = profile.originCode !== null && origin === profile.originCode;
  const hostMatch = profile.destinationCode !== null && host === profile.destinationCode;
  const exact = originMatch && hostMatch;
  if (exact) {
    reasons.push("exact_match");
    score += 100;
  } else {
    if (hostMatch) {
      reasons.push("destination_match");
      score += 50;
    }
    if (originMatch) {
      reasons.push("origin_match");
      if (host === null) {
        reasons.push("worldwide");
        score += 30;
      } else {
        score += 20;
      }
    }
  }
  if (profile.queryWords && profile.queryWords.length > 0) {
    if (nameMatches(group, profile.queryWords)) {
      reasons.push("name_match");
      score += 40;
    } else if (!exact) {
      // The member asked for a group by name: one that neither matches the name nor is theirs exactly is not an answer.
      return null;
    }
  }
  if (score === 0) return null;
  const members = group.members ?? 0;
  score += Math.min(members, MEMBERS_TIEBREAK_CAP) / MEMBERS_TIEBREAK_CAP;
  return { group, origin, host, score, reasons, exact };
}

/** The groups that fit, best first; a group with nothing in common with the member is left out. */
export function rankGroups(groups: readonly MatchableGroup[], profile: GroupMatchProfile, limit = 10): GroupMatch[] {
  return groups
    .map((group) => scoreGroup(group, profile))
    .filter((match): match is GroupMatch => match !== null)
    .sort((a, b) => b.score - a.score || (b.group.members ?? 0) - (a.group.members ?? 0) || a.group.name.localeCompare(b.group.name))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
