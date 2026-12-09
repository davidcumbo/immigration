import { localeTag } from '../../lib/i18n/language';
import { cleanItemText } from '../../lib/panfiloPlatform';
import { formatMoney } from '../../lib/money';
import { budgetCategoryKey, categoryKey, formatDate, priorityKey, stageTitleKey, statusKey } from '../relocation/format';

/**
 * What a card writes, field by field, in the member's words: read from the arguments its token signs,
 * so Confirm does exactly what the card says. A card that said only "Atualizar a tarefa" wrote a
 * priority nobody saw, and a newer proposal that left a field out took its place unseen (review,
 * 2026-10-25). The headline (the Worker's summary) names what the card acts on — a new row's name, a
 * rename — so the name is not repeated here. A booking has its own review (BookingReviewRows).
 */

export type Translate = (key: string) => string;
type Show = (value: unknown, args: Readonly<Record<string, unknown>>, t: Translate, language: string) => string | null;

const words: Show = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
/** A row's name exactly as Confirm writes it, when the headline's cleaned form (cleanItemText) shows it otherwise. */
const exactName = (max: number): Show => (value) => {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name !== cleanItemText(name, max) ? name : null;
};
/** A text the change writes. On a row that exists an empty one erases what was there (journey_*_upsert writes NULL): the card says so. */
const prose: Show = (value, args, t) => {
  if (typeof value !== 'string') return null;
  return value.trim() || (typeof args.id === 'string' ? t('relocFieldCleared') : null);
};
const day: Show = (value, _args, _t, language) => (typeof value === 'string' ? formatDate(value, language) || value : null);
const yesNo: Show = (value, _args, t) => (typeof value === 'boolean' ? t(value ? 'yes' : 'no') : null);
const named = (keyOf: (value: string) => string | null): Show => (value, _args, t) => {
  const key = typeof value === 'string' ? keyOf(value) : null;
  return key ? t(key) : null;
};
const stage = named(stageTitleKey);

/** An amount with the currency the card writes with it, cents and all. */
const money = (currencyKey: string): Show => (value, args, _t, language) => {
  if (typeof value !== 'number') return null;
  const currency = args[currencyKey];
  const cents = Number.isInteger(value) ? 0 : 2;
  return typeof currency === 'string'
    ? formatMoney(value, currency.toUpperCase(), localeTag(language), cents)
    : new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: cents }).format(value);
};
/** A currency changed alone: with an amount it is already in the amount's line. */
const currencyAlone = (amountKey: string): Show => (value, args) => (typeof value === 'string' && typeof args[amountKey] !== 'number' ? value.toUpperCase() : null);

/** Per tool: the argument, its label, how its value reads — in the order of the dashboard's own forms. */
const FIELDS: Readonly<Record<string, ReadonlyArray<readonly [key: string, label: string, show: Show]>>> = {
  create_or_update_task: [
    ['title', 'title', exactName(200)],
    ['status', 'status', named(statusKey)],
    ['priority', 'relocTaskPriority', named(priorityKey)],
    ['category', 'relocTaskCategory', named(categoryKey)],
    ['stage', 'relocTaskStage', stage],
    ['due_date', 'relocTaskDue', day],
    ['description', 'description', prose],
  ],
  create_or_update_milestone: [
    ['title', 'title', exactName(160)],
    ['stage', 'relocTaskStage', stage],
    ['target_date', 'relocTargetDate', day],
    ['reached', 'relocMilestoneReached', yesNo],
    ['description', 'description', prose],
  ],
  create_or_update_budget_item: [
    ['label', 'relocBudgetLabel', exactName(160)],
    ['planned_amount', 'relocBudgetAmount', money('currency')],
    ['currency', 'relocCurrency', currencyAlone('planned_amount')],
    ['category', 'relocBudgetCategory', named(budgetCategoryKey)],
    ['stage', 'relocTaskStage', stage],
    ['notes', 'notes', prose],
  ],
  create_relocation_plan: [
    ['destination_country', 'relocDestination', words],
    ['origin_country', 'relocOrigin', words],
    ['goal_type', 'relocGoal', words],
    ['purpose', 'relocPurpose', words],
    ['visa_type', 'relocVisa', words],
    ['timeline', 'relocTimelineField', words],
    ['travel_date', 'relocTravelDate', day],
    ['current_stage', 'relocStage', stage],
    ['initial_budget', 'relocInitialBudget', money('budget_currency')],
    ['budget_currency', 'relocCurrency', currencyAlone('initial_budget')],
  ],
  // Member writes the Painel chat proposes (confirm on a card — same form language as the tools above).
  apply_to_job: [
    ['job_id', 'id', words],
    ['cover_note', 'notes', prose],
  ],
  save_listing: [
    ['listing_id', 'id', words],
  ],
  cancel_booking: [
    ['booking_id', 'id', words],
    ['reason', 'notes', prose],
  ],
  reschedule_booking: [
    ['booking_id', 'id', words],
    ['starts_at', 'relocTravelDate', day],
  ],
  attach_documents_to_quote_request: [
    ['request_id', 'id', words],
  ],
  register_for_event: [
    ['event_id', 'id', words],
  ],
  cancel_event_registration: [
    ['event_id', 'id', words],
  ],
  save_market_product: [
    ['product_id', 'id', words],
    ['cart_name', 'title', words],
  ],
  buy_market_product: [
    ['product_id', 'id', words],
  ],
  join_community_group: [
    ['group_id', 'id', words],
    ['name', 'title', words],
  ],
  leave_community_group: [
    ['group_id', 'id', words],
    ['name', 'title', words],
  ],
  save_dependent: [
    ['full_name', 'title', words],
    ['relationship', 'relocGoal', words],
    ['nationality', 'relocOrigin', words],
  ],
  remove_dependent: [
    ['dependent_id', 'id', words],
  ],
  seed_post_arrival_plan: [
    ['arrival_date', 'relocTravelDate', day],
  ],
  set_arrival_checklist_step: [
    ['step_id', 'id', words],
    ['done', 'relocMilestoneReached', yesNo],
  ],
  book_travel_option: [
    ['option_id', 'id', words],
  ],
};

/** Confirmation-card rows for save_talent_profile — a table of every section/field the member agrees to. */
function talentCvChangeRows(args: Readonly<Record<string, unknown>>): Array<[string, string]> {
  if (!Array.isArray(args.changes)) return [];
  const rows: Array<[string, string]> = [];
  for (const entry of args.changes.slice(0, 40)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.section !== 'string' || typeof row.field !== 'string' || typeof row.value !== 'string') continue;
    const sectionLabel = row.section.trim();
    const fieldLabel = row.field.trim();
    const shown = row.value.trim();
    if (!sectionLabel || !fieldLabel || !shown) continue;
    rows.push([`${sectionLabel} · ${fieldLabel}`, shown]);
  }
  return rows;
}

/** The lines of a card: [label, value], each a field its change writes. */
export function proposalFields(tool: string, args: Readonly<Record<string, unknown>>, t: Translate, language: string): Array<[string, string]> {
  if (tool === 'save_talent_profile') return talentCvChangeRows(args);
  return (FIELDS[tool] ?? []).flatMap(([key, label, show]): Array<[string, string]> => {
    const value = key in args ? show(args[key], args, t, language) : null;
    return value ? [[t(label), value]] : [];
  });
}
