export type EntityType =
  | "DISEASE"
  | "SYMPTOM"
  | "MEDICATION"
  | "ALLERGY"
  | "TREATMENT";

export type NoteStatus = "processing" | "done" | "failed";

export interface NoteRow {
  id: string;
  image_path: string | null;
  ocr_text: string | null;
  status: NoteStatus;
  error: string | null;
  created_at: string;
}

export interface EntityRow {
  id: string;
  note_id: string;
  type: EntityType;
  text: string;
  negated: boolean;
  dose: string | null;
  code_system: string | null;
  code: string | null;
  preferred_term: string | null;
  confidence: number | null;
}

export interface RelationRow {
  id: string;
  note_id: string;
  head: string;
  relation_type: string;
  tail: string;
}

export const ENTITY_COLORS: Record<
  EntityType,
  { label: string; hex: string; badge: string; highlight: string }
> = {
  DISEASE: {
    label: "Disease",
    hex: "#ef4444",
    badge: "bg-red-100 text-red-800 border-red-200",
    highlight: "bg-red-100 text-red-900 border-b-2 border-red-500",
  },
  SYMPTOM: {
    label: "Symptom",
    hex: "#f97316",
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    highlight: "bg-orange-100 text-orange-900 border-b-2 border-orange-500",
  },
  MEDICATION: {
    label: "Medication",
    hex: "#3b82f6",
    badge: "bg-blue-100 text-blue-800 border-blue-200",
    highlight: "bg-blue-100 text-blue-900 border-b-2 border-blue-500",
  },
  ALLERGY: {
    label: "Allergy",
    hex: "#a855f7",
    badge: "bg-purple-100 text-purple-800 border-purple-200",
    highlight: "bg-purple-100 text-purple-900 border-b-2 border-purple-500",
  },
  TREATMENT: {
    label: "Treatment",
    hex: "#10b981",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    highlight: "bg-emerald-100 text-emerald-900 border-b-2 border-emerald-500",
  },
};
