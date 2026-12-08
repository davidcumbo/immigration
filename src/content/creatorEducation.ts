/**
 * Creator / specialist education — clear training for someone new to the hub.
 * Language packs live under ./creatorEducation/ (one file per lang) so the page
 * can lazy-load only the delivery language on weak networks.
 */
export {
  CREATOR_EDUCATION,
  CREATOR_EDUCATION_SECTION_IDS,
  loadCreatorEducationGuide,
  type CreatorEducationGuide,
  type CreatorEducationLang,
  type CreatorEducationSection,
} from './creatorEducation/index';
