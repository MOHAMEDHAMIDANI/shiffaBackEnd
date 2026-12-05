/**
 * Every specialty record type and episode kind. Adding a specialty module =
 * writing its definitions file and listing it here (no new table, endpoint
 * or page).
 */
import { GYNECOLOGY_RECORD_TYPES, PREGNANCY_EPISODE } from './gynecology';
import { CARDIOLOGY_RECORD_TYPES } from './cardiology';
import { ENDOCRINOLOGY_RECORD_TYPES } from './endocrinology';
import { PEDIATRICS_RECORD_TYPES } from './pediatrics';
import { OPHTHALMOLOGY_RECORD_TYPES } from './ophthalmology';
import { DERMATOLOGY_RECORD_TYPES } from './dermatology';
import { ENT_RECORD_TYPES } from './ent';
import { FRACTURE_EPISODE, MSK_RECORD_TYPES } from './msk';
import { LUNG_RECORD_TYPES } from './lung';
import { MENTAL_RECORD_TYPES } from './mental';
import { NEURO_RECORD_TYPES } from './neuro';
import { GI_RECORD_TYPES } from './gi';
import { KIDNEY_RECORD_TYPES, URO_RECORD_TYPES } from './kidney';
import { CANCER_EPISODE, ONCO_RECORD_TYPES } from './oncology';
import { SURGERY_RECORD_TYPES } from './surgery';
import { NUTRITION_RECORD_TYPES, SESSION_SERIES_EPISODE, SESSIONS_RECORD_TYPES } from './sessions';
import { DIARY_RECORD_TYPES } from './diaries';
import type { EpisodeKindDef, RecordTypeDef } from './types';

export const RECORD_TYPES: RecordTypeDef[] = [
  ...GYNECOLOGY_RECORD_TYPES,
  ...CARDIOLOGY_RECORD_TYPES,
  ...ENDOCRINOLOGY_RECORD_TYPES,
  ...PEDIATRICS_RECORD_TYPES,
  ...OPHTHALMOLOGY_RECORD_TYPES,
  ...DERMATOLOGY_RECORD_TYPES,
  ...ENT_RECORD_TYPES,
  ...MSK_RECORD_TYPES,
  ...LUNG_RECORD_TYPES,
  ...MENTAL_RECORD_TYPES,
  ...NEURO_RECORD_TYPES,
  ...GI_RECORD_TYPES,
  ...KIDNEY_RECORD_TYPES,
  ...URO_RECORD_TYPES,
  ...ONCO_RECORD_TYPES,
  ...SURGERY_RECORD_TYPES,
  ...SESSIONS_RECORD_TYPES,
  ...NUTRITION_RECORD_TYPES,
  ...DIARY_RECORD_TYPES,
];

export const EPISODE_KINDS: EpisodeKindDef[] = [PREGNANCY_EPISODE, FRACTURE_EPISODE, CANCER_EPISODE, SESSION_SERIES_EPISODE];

const BY_KEY = new Map(RECORD_TYPES.map((d) => [d.key, d]));
const EP_BY_KEY = new Map(EPISODE_KINDS.map((d) => [d.key, d]));

export function getRecordType(key: string): RecordTypeDef | undefined {
  return BY_KEY.get(key);
}

export function getEpisodeKind(key: string): EpisodeKindDef | undefined {
  return EP_BY_KEY.get(key);
}
