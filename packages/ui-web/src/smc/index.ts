// SMC-17: the shared Studio, moodboard and community design layer (web). Compositions of the kit;
// inert until a screen uses them behind its own flag and `smc_design_layer`.
export { ACCESSIBILITY_EVENT, useAccessibilityPrefs } from './accessibility';
export { BudgetBandChip, PriceChip } from './chips';
export { ExpertAnswerCard, QuestionCard, VerifiedMark } from './community';
export {
  bandWords,
  formatAsOf,
  formatRupees,
  PRICE_TYPE_WORDS,
  verifiedPriceWords,
  type BudgetBandView,
} from './format';
export {
  CreditLine,
  LabelChip,
  labelWords,
  MatchLabel,
  provenanceKind,
  ReasonChip,
  type ProvenanceFields,
  type ProvenanceKind,
} from './labels';
export {
  prefersReducedMotion,
  REDUCED_MOTION_QUERY,
  smcMotion,
  smcTransition,
  type SmcMotion,
  type SmcMotionName,
} from './motion';
export { CreateDisc, CreateTile, RailItem } from './shell';
export { SmcSkeleton, StateBlock, type StateKind } from './StateBlock';
export { SuggestionCard, type SuggestionState } from './SuggestionCard';
