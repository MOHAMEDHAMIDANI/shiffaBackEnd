/**
 * Specialty record types are DATA: each describes the fields of one clinical
 * record (an antenatal visit, an ECG, a refraction…), how they are validated,
 * which values are computed by the server and which are charted over time.
 *
 * The same definition drives the server validation (specialty-record.service)
 * and the generic form, flowsheet and trend chart on the website.
 */
import type { L3, SpecialtyModuleKey } from '../../catalog/specialties.data';

export type { L3 };

export interface SelectOption {
  value: string;
  label: L3;
}

interface FieldBase {
  key: string;
  label: L3;
  /** Short help shown under the input. */
  hint?: L3;
  required?: boolean;
  /** Section heading this field belongs to (fields of one section are shown together). */
  section?: string;
  /**
   * Stable value (treatment, diagnosis, target, device…): a new record starts
   * with the value of the patient's last record of the same type. Measurements
   * never carry over, so an old value is never saved as today's.
   */
  carry?: boolean;
  /** Show only when another field has one of these values. */
  showIf?: { field: string; in: Array<string | number | boolean> };
}

export interface NumberField extends FieldBase {
  type: 'number';
  unit?: string;
  min?: number;
  max?: number;
  /** Decimals kept (0 = integer). */
  decimals?: number;
  /** Shown with its sign and all decimals (+1.25, -2.00): optical powers. */
  signed?: boolean;
}
export interface TextField extends FieldBase {
  type: 'text';
  maxLength?: number;
  multiline?: boolean;
}
export interface SelectField extends FieldBase {
  type: 'select';
  options: SelectOption[];
  /** 'scale': a questionnaire item, answered with one tap on a row of choices. */
  display?: 'scale';
}
export interface MultiField extends FieldBase {
  type: 'multi';
  options: SelectOption[];
}
export interface BooleanField extends FieldBase {
  type: 'boolean';
}
export interface DateField extends FieldBase {
  type: 'date';
}
/** Right / left pair (eyes, ears, limbs…). Stored as { right, left }. */
export interface BilateralField extends FieldBase {
  type: 'bilateral';
  of: Omit<NumberField, 'key' | 'label'> | Omit<SelectField, 'key' | 'label'> | Omit<TextField, 'key' | 'label'>;
  /** Labels of the two sides (default: right / left). */
  sides?: { right: L3; left: L3 };
}

/**
 * A spot on a drawing (body map…). Stored as { view, x, y }: the drawing's view
 * (front / back) and the position in percent of its width and height.
 */
export interface MapPointField extends FieldBase {
  type: 'mapPoint';
  map: 'body';
  /** Fields the form fills from the spot's anatomical region: a site select and its detail text. */
  fills?: { region?: string; detail?: string };
}
export const MAP_VIEWS: Record<MapPointField['map'], Record<string, L3>> = {
  body: {
    front: { fr: 'Face antérieure', en: 'Front', ar: 'الوجه الأمامي' },
    back: { fr: 'Face postérieure', en: 'Back', ar: 'الوجه الخلفي' },
  },
};

/**
 * Findings drawn on a clinical picture of both sides (front of the eye, fundus,
 * eardrum). Stored as a list of { side, x, y, note }: x / y in percent of the
 * picture, a short note per mark.
 */
export interface MarksField extends FieldBase {
  type: 'marks';
  drawing: 'eyeFront' | 'fundus' | 'eardrum';
}
export const MARKS_MAX = 20;
export const MARK_NOTE_MAX = 80;

/**
 * Joint count on a joint chart (DAS28: shoulders, elbows, wrists, MCP 1-5,
 * PIP 1-5 and knees, both sides). Stored as { tender: id[], swollen: id[] }.
 */
export interface JointsField extends FieldBase {
  type: 'joints';
  set: 'das28';
}
const SIDE_IDS = (ids: string[]) => ['R', 'L'].flatMap((s) => ids.map((id) => `${id}_${s}`));
export const JOINT_SETS: Record<JointsField['set'], string[]> = {
  das28: [
    ...SIDE_IDS(['SHOULDER', 'ELBOW', 'WRIST']),
    ...SIDE_IDS([1, 2, 3, 4, 5].flatMap((n) => [`MCP${n}`, `PIP${n}`])),
    ...SIDE_IDS(['KNEE']),
  ],
};

export type InputField = NumberField | TextField | SelectField | MultiField | BooleanField | DateField | BilateralField | MapPointField | MarksField | JointsField;

/** Context given to computed fields and flags. */
export interface ComputeContext {
  /** Date of the record (YYYY-MM-DD). */
  recordedOn: string;
  patient: { sex: 'M' | 'F' | null; dateOfBirth: string | null };
  /** Data of the episode the record belongs to (e.g. the pregnancy's LMP). */
  episode: Record<string, any> | null;
}

/** A value the server computes from the inputs; read-only in the form. */
export interface ComputedField {
  key: string;
  label: L3;
  unit?: string;
  section?: string;
  /** Kind of value, for display. */
  format?: 'number' | 'text' | 'weeks';
  /** Number shown with its sign and fixed decimals (diopters). */
  signed?: boolean;
  decimals?: number;
  /** Labels of coded text values (the value is a code such as 'HIGH'). */
  options?: SelectOption[];
  compute: (data: Record<string, any>, ctx: ComputeContext) => number | string | null;
}

/** A warning raised by the values (shown on the record and in the episode banner). */
export interface FlagRule {
  key: string;
  label: L3;
  level: 'info' | 'warning' | 'danger';
  when: (data: Record<string, any>, ctx: ComputeContext) => boolean;
}

export interface ChartDef {
  /** Field (input or computed) plotted over time. For a bilateral field both sides are plotted. */
  field: string;
  /** X axis: the record date, or a computed field such as gestational weeks. */
  x?: 'date' | string;
  label?: L3;
  /** Normal range band. */
  normal?: { min?: number; max?: number };
}

export interface RecordTypeDef {
  key: string;
  module: SpecialtyModuleKey;
  label: L3;
  /** Episode kind this record belongs to (e.g. PREGNANCY); null = standalone. */
  episodeKind?: string;
  /** Section labels, keyed by section id, in display order. */
  sections?: Record<string, L3>;
  fields: InputField[];
  computed?: ComputedField[];
  flags?: FlagRule[];
  charts?: ChartDef[];
  /** Saving this record closes its episode with this status (e.g. a delivery → DELIVERED). */
  closesEpisode?: string;
  /** Columns shown in the flowsheet table (defaults to the first fields). */
  summary?: string[];
  /**
   * A document handed to the patient (glasses prescription, audiogram): the
   * patient can download its PDF too. Doctors can print any record.
   */
  printable?: boolean;
  /**
   * "All normal" values, on top of the automatic ones (every select with a
   * NORMAL option). Text values are given in the three languages.
   */
  normal?: Record<string, unknown>;
  /**
   * A diary the patient keeps (seizures, headaches, blood glucose): the patient
   * or a family member managing their account writes entries from "Mes suivis";
   * the doctor of the module reads them in the flowsheet.
   */
  patientDiary?: boolean;
  /** Photos / documents can be attached (lesion photos, fundus, ultrasound images, ECG trace). */
  attachments?: boolean;
  /**
   * Personal notes of the treating specialty (psychotherapy notes): read only by
   * doctors of the same module, never shown to the patient, never printed in the
   * visit report or copied into the consultation note.
   */
  confidential?: boolean;
}

export interface EpisodeKindDef {
  key: string;
  module: SpecialtyModuleKey;
  label: L3;
  fields: InputField[];
  computed?: ComputedField[];
  flags?: FlagRule[];
  /** Date field the follow-up starts on (the LMP, the injury date); default: today. */
  startField?: string;
  /** Outcomes that close the episode. */
  closeStatuses: SelectOption[];
  /** Line shown in the banner, built from data + computed values. */
  banner?: (data: Record<string, any>, ctx: ComputeContext) => L3 | null;
}
