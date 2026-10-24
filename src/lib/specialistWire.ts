import {
  isWireBooleanOrNull, isWireNumberOrNull, isWireRecord, isWireStringListOrNull, isWireStringOrNull, wireShapeError,
  type WireRecord,
} from './schedulingWire';
import type { SpecialistStats, SpecialistSummary } from './specialistProfile';

/**
 * Reading a specialist off the wire — pure, no client, so every screen and the public fetcher share
 * one reading of each payload:
 *   - the owner's row (specialist_update's answer; the Hub's select of SPECIALIST_SUMMARY_COLUMNS);
 *   - someone else's listed page as the Worker's profile view carries it (get_cached_profile_view's
 *     `businessProfile`), which adds the stats the database computes on the way out;
 *   - the public envelope (public_specialist_profile), which withholds the professional contacts.
 * Each key the contract names is checked, as every scheduling payload is (./schedulingWire.ts): a
 * shape the contract does not promise throws, naming the parser and the key. No cast stands
 * between the database and the screens.
 */

/** The professional facts every read of a specialist carries. */
type SpecialistFacts = Omit<SpecialistSummary, 'email' | 'phone' | 'admin_message' | 'deactivated_until'>;

/** Someone else's listed page as the Worker's profile view carries it. */
export type ViewedSpecialist = Omit<SpecialistSummary, 'admin_message' | 'deactivated_until'> & SpecialistStats;

/** A specialist's public profile: the person, and the professional extension of their profile. */
export interface PublicSpecialistProfile {
  profile: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
    poster_url: string | null;
    poster_background_id: string | null;
    bio: string | null;
    profession: string | null;
    country: string | null;
    current_city: string | null;
    created_at: string | null;
    companions_count: number;
  };
  specialist: Omit<SpecialistFacts, 'owner_id'> & SpecialistStats & { owner_id: string };
}

/** The row, when it is one and carries its id; the id names the failure either way. */
function rowWithId(raw: unknown, parser: string, key = 'id'): WireRecord & { id: string } {
  if (!isWireRecord(raw) || typeof raw.id !== 'string') throw wireShapeError(parser, key);
  return { ...raw, id: raw.id };
}

function text(row: WireRecord, key: string, parser: string): string | null {
  const value = row[key];
  if (!isWireStringOrNull(value)) throw wireShapeError(parser, key);
  return value;
}

function readFacts(row: WireRecord & { id: string }, parser: string): SpecialistFacts {
  const { categories, is_verified } = row;
  if (!isWireStringListOrNull(categories)) throw wireShapeError(parser, 'categories');
  if (!isWireBooleanOrNull(is_verified)) throw wireShapeError(parser, 'is_verified');
  return {
    id: row.id,
    owner_id: text(row, 'owner_id', parser),
    public_id: text(row, 'public_id', parser),
    status: text(row, 'status', parser),
    categories,
    category: text(row, 'category', parser),
    address: text(row, 'address', parser),
    continent_id: text(row, 'continent_id', parser),
    country_id: text(row, 'country_id', parser),
    is_verified,
  };
}

function readStats(row: WireRecord, parser: string): SpecialistStats {
  const { has_menu, rating, reviews } = row;
  if (typeof has_menu !== 'boolean') throw wireShapeError(parser, 'has_menu');
  if (!isWireNumberOrNull(rating)) throw wireShapeError(parser, 'rating');
  if (typeof reviews !== 'number') throw wireShapeError(parser, 'reviews');
  return { has_menu, rating, reviews };
}

/** The owner's row: the keys of SPECIALIST_SUMMARY_COLUMNS. */
export function parseSpecialistSummary(raw: unknown): SpecialistSummary {
  const parser = 'parseSpecialistSummary';
  const row = rowWithId(raw, parser);
  return {
    ...readFacts(row, parser),
    email: text(row, 'email', parser),
    phone: text(row, 'phone', parser),
    admin_message: text(row, 'admin_message', parser),
    deactivated_until: text(row, 'deactivated_until', parser),
  };
}

/** Someone else's listed page from the Worker's profile view. */
export function parseViewedSpecialist(raw: unknown): ViewedSpecialist {
  const parser = 'parseViewedSpecialist';
  const row = rowWithId(raw, parser);
  return {
    ...readFacts(row, parser),
    email: text(row, 'email', parser),
    phone: text(row, 'phone', parser),
    ...readStats(row, parser),
  };
}

/**
 * The public envelope. A specialist always has an owner here — only a listed page of an active
 * owner answers — so an envelope without one is not this contract.
 */
export function parsePublicSpecialistProfile(raw: unknown): PublicSpecialistProfile {
  const parser = 'parsePublicSpecialistProfile';
  if (!isWireRecord(raw)) throw wireShapeError(parser, 'envelope');
  const person = rowWithId(raw.profile, parser, 'profile');
  const { companions_count } = person;
  if (typeof companions_count !== 'number') throw wireShapeError(parser, 'companions_count');
  const page = rowWithId(raw.specialist, parser, 'specialist');
  const facts = readFacts(page, parser);
  if (facts.owner_id === null) throw wireShapeError(parser, 'owner_id');
  return {
    profile: {
      id: person.id,
      full_name: text(person, 'full_name', parser),
      avatar_url: text(person, 'avatar_url', parser),
      poster_url: text(person, 'poster_url', parser),
      poster_background_id: text(person, 'poster_background_id', parser),
      bio: text(person, 'bio', parser),
      profession: text(person, 'profession', parser),
      country: text(person, 'country', parser),
      current_city: text(person, 'current_city', parser),
      created_at: text(person, 'created_at', parser),
      companions_count,
    },
    specialist: { ...facts, owner_id: facts.owner_id, ...readStats(page, parser) },
  };
}
