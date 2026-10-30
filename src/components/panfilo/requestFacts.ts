import { countryName, geoLanguage } from '../../lib/geo/countries';
import { PANFILO_MODE_LABEL_KEYS } from '../../lib/panfiloHub';
import type { PanfiloCaseType, PanfiloHelpKind, PanfiloModeWanted, PanfiloTimeWindow } from '../../lib/panfiloQuotes';
import type { PanfiloReason } from '../../lib/relocationClient';
import type { Translate } from '../ai/proposalFields';

/**
 * The vocabulary of a request for quotes (Modo PANFILO.ai), code by code: the member reads the same
 * words on the request card and in the tracker that the specialist reads in the Hub, because every
 * code is translated once, here. Nothing here comes from a model: a code the contract does not name
 * never reaches a screen (parseProposalPreview refuses it).
 */
export const CASE_TYPE_KEYS: Readonly<Record<PanfiloCaseType, string>> = {
  no_listed_service: 'panfiloRequestCaseNoListedService',
  document_review: 'panfiloRequestCaseDocumentReview',
  legal_review: 'panfiloRequestCaseLegalReview',
};

/** The kinds of help are the specialist kinds the directories already name: one word per kind. */
export const HELP_KIND_KEYS: Readonly<Record<PanfiloHelpKind, string>> = {
  lawyer: 'relocSpecialistKind_lawyer',
  translator: 'relocSpecialistKind_translator',
  consultant: 'relocSpecialistKind_consultant',
  agency: 'relocSpecialistKind_agency',
  language: 'relocSpecialistKind_language',
  visa: 'relocSpecialistKind_visa',
  banking: 'relocSpecialistKind_banking',
};

/** The formats carry the booking screens' names; "any" is the request's own word. */
export const MODE_WANTED_KEYS: Readonly<Record<PanfiloModeWanted, string>> = {
  ...PANFILO_MODE_LABEL_KEYS,
  any: 'panfiloRequestModeAny',
};

export const TIME_WINDOW_KEYS: Readonly<Record<PanfiloTimeWindow, string>> = {
  this_week: 'panfiloRequestWindowThisWeek',
  two_weeks: 'panfiloRequestWindowTwoWeeks',
  month: 'panfiloRequestWindowMonth',
  flexible: 'panfiloRequestWindowFlexible',
};

/** Why a specialist was ranked, as the member reads it beside the name (never "o melhor": the reasons are the claim). */
export const REASON_KEYS: Readonly<Record<PanfiloReason, string>> = {
  exact_kind: 'panfiloReasonExactKind',
  verified: 'panfiloReasonVerified',
  rating: 'panfiloReasonRating',
  country: 'panfiloReasonCountry',
  language: 'panfiloReasonLanguage',
};

export interface RequestFacts {
  caseType: PanfiloCaseType;
  helpKind: PanfiloHelpKind;
  /** ISO 3166-1 alpha-2, as the request stores it. */
  country: string;
  mode: PanfiloModeWanted;
  window: PanfiloTimeWindow;
}

/** The facts of a request as review lines, label and value, in the order the specialist sees them. */
export function requestFactRows(facts: RequestFacts, t: Translate, language: string): Array<[string, string]> {
  return [
    [t('panfiloRequestCaseLabel'), t(CASE_TYPE_KEYS[facts.caseType])],
    [t('panfiloRequestKindLabel'), t(HELP_KIND_KEYS[facts.helpKind])],
    [t('panfiloRequestCountry'), countryName(facts.country, geoLanguage(language)) || facts.country],
    [t('panfiloRequestModeLabel'), t(MODE_WANTED_KEYS[facts.mode])],
    [t('panfiloRequestWindowLabel'), t(TIME_WINDOW_KEYS[facts.window])],
  ];
}
