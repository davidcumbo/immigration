/**
 * Every consequential Business Panfilo write tool that must render a confirmation
 * card in `src/business/panfilo/ProposalCard.tsx`. Keep in lockstep with that UI —
 * `panfilo.test.ts` fails if a consequential tool is missing here.
 */
export const BUSINESS_CHAT_CARD_KINDS = [
  'save_job_draft',
  'publish_job',
  'evaluate_application',
  'move_application_stage',
  'save_product_draft',
  'update_product',
  'publish_product',
  'pause_product',
  'set_relocation_stage',
  'save_campaign_draft',
  'save_creative_draft',
  'attach_creatives_to_campaign',
  'submit_campaign_draft',
  'pause_ads_campaign',
  'withdraw_ads_campaign',
  'change_ads_campaign_budget',
  'update_ads_campaign',
  'update_ads_creative',
  'link_ads_account',
  'unlink_ads_account',
  'request_ads_verification',
  'open_case_from_lead',
  'queue_case_draft',
  // Case / desk writes (were minted but ProposalCard returned null)
  'create_case',
  'request_document',
  'generate_form_draft',
  'send_client_message',
  'create_booking_draft',
  'create_calendar_event',
  'escalate_to_human',
] as const;

export type BusinessChatCardKind = (typeof BUSINESS_CHAT_CARD_KINDS)[number];

export const BUSINESS_CHAT_CARD_KIND_SET: ReadonlySet<string> = new Set(BUSINESS_CHAT_CARD_KINDS);

export function isBusinessChatCardKind(tool: string): tool is BusinessChatCardKind {
  return BUSINESS_CHAT_CARD_KIND_SET.has(tool);
}
