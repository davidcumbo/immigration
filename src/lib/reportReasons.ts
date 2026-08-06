// Stable, language-independent reason codes stored in reports.reason. Shared between
// the report picker (PostCard) and the admin reports table, which translates the code
// back to a label for display. 'other' is stored with the reporter's own typed text
// instead of the code, since there's no fixed label to translate for free text.
export const REPORT_REASONS: { code: string; translationKey: string }[] = [
  { code: 'fake_info', translationKey: 'reportReasonFakeInfo' },
  { code: 'fraud', translationKey: 'reportReasonFraud' },
  { code: 'suspicious_job', translationKey: 'reportReasonSuspiciousJob' },
  { code: 'suspicious_accommodation', translationKey: 'reportReasonSuspiciousAccommodation' },
  { code: 'fake_profile', translationKey: 'reportReasonFakeProfile' },
  { code: 'offensive_content', translationKey: 'reportReasonOffensiveContent' },
  { code: 'spam', translationKey: 'reportReasonSpam' },
  { code: 'personal_info', translationKey: 'reportReasonPersonalInfo' },
  { code: 'illegal_activity', translationKey: 'reportReasonIllegalActivity' },
  { code: 'other', translationKey: 'reportReasonOther' },
];

const REASON_BY_CODE = new Map(REPORT_REASONS.map((r) => [r.code, r]));

export function reportReasonLabel(reason: string | null | undefined, t: (key: string) => string): string {
  if (!reason) return '';
  const known = REASON_BY_CODE.get(reason);
  return known ? t(known.translationKey) : reason;
}
