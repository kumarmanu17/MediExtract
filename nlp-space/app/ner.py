import re
from dataclasses import dataclass
from typing import List, Optional, Tuple
from transformers import pipeline

LABEL_MAP = {
    "Disease_disorder": "DISEASE",
    "Sign_symptom": "SYMPTOM",
    "Medication": "MEDICATION",
    "Therapeutic_procedure": "TREATMENT",
}

NEGATION_PATTERN = re.compile(
    r"\b(?:no|denies|denied|without|negative\s+for|ruled\s+out|no\s+evidence\s+of|not)\b",
    re.IGNORECASE,
)

ALLERGY_PATTERNS = [
    re.compile(
        r"\b(?:allergic\s+to|hypersensitivity\s+to|allergy\s*:\s*|allergies\s*:\s*)"
        r"([A-Za-z0-9][A-Za-z0-9\-\s/,]{1,60}?)(?=[.;\n]|$|\band\b)",
        re.IGNORECASE,
    ),
]

TREATMENT_CUE_PATTERN = re.compile(
    r"\b(?:advised|recommend(?:ed)?|start(?:ed)?|follow[\s\-]?up|avoid)\s+"
    r"(?:to\s+)?([A-Za-z0-9][A-Za-z0-9\-\s/,]{2,70}?)(?=[.;\n]|$)",
    re.IGNORECASE,
)


@dataclass
class RawEntity:
    """Internal entity representation with character offsets for relation extraction."""

    type: str
    text: str
    start: int
    end: int
    confidence: float
    negated: bool = False
    dose: Optional[str] = None


class ClinicalNER:
    """Biomedical NER + clinical rule-based extraction and negation detection."""

    def __init__(self) -> None:
        self.pipe = pipeline(
            "token-classification",
            model="d4data/biomedical-ner-all",
            aggregation_strategy="simple",
        )

    def _merge_subwords_and_adjacent(
        self, raw_results: List[dict], text: str
    ) -> List[dict]:
        """Merge subword fragments (##) and adjacent same-label spans, dropping score < 0.5."""
        filtered = [r for r in raw_results if float(r.get("score", 0.0)) >= 0.5]
        if not filtered:
            return []

        merged: List[dict] = []
        for item in filtered:
            word = str(item.get("word", "")).strip()
            group = str(item.get("entity_group", ""))
            start = int(item.get("start", 0))
            end = int(item.get("end", 0))
            score = float(item.get("score", 0.0))

            if not word:
                continue

            if merged:
                prev = merged[-1]
                gap = start - prev["end"]
                is_subword = word.startswith("##")
                same_group_adjacent = prev["entity_group"] == group and 0 <= gap <= 1

                if is_subword or same_group_adjacent:
                    prev["end"] = max(prev["end"], end)
                    prev["word"] = text[prev["start"] : prev["end"]].strip()
                    prev["score"] = min(prev["score"], score)
                    continue

            clean_word = text[start:end].strip() if end > start else word.lstrip("#")
            merged.append(
                {
                    "entity_group": group,
                    "word": clean_word,
                    "start": start,
                    "end": end,
                    "score": score,
                }
            )

        return merged

    def _is_negated(self, text: str, start: int) -> bool:
        """Check for negation cues in the clause immediately preceding the entity."""
        window_start = max(0, start - 50)
        prefix = text[window_start:start]
        # Stop at sentence boundaries so negation from a previous sentence doesn't leak
        last_boundary = max(prefix.rfind("."), prefix.rfind(";"), prefix.rfind("\n"))
        if last_boundary != -1:
            prefix = prefix[last_boundary + 1 :]
        return bool(NEGATION_PATTERN.search(prefix))

    def _attach_dosages(
        self, entities: List[RawEntity], dosages: List[Tuple[str, int, int]]
    ) -> None:
        """Attach each Dosage mention to the nearest MEDICATION entity."""
        meds = [e for e in entities if e.type == "MEDICATION"]
        if not meds or not dosages:
            return

        for dose_text, d_start, d_end in dosages:
            dose_center = (d_start + d_end) / 2
            nearest_med = min(
                meds,
                key=lambda m: abs(((m.start + m.end) / 2) - dose_center),
            )
            # Only attach if reasonably close (within ~120 chars)
            if abs(((nearest_med.start + nearest_med.end) / 2) - dose_center) <= 120:
                nearest_med.dose = (
                    f"{nearest_med.dose} {dose_text}".strip()
                    if nearest_med.dose
                    else dose_text
                )

    def extract(self, text: str) -> List[RawEntity]:
        """Run transformer NER + rule-based allergy/treatment/negation extraction."""
        if not text.strip():
            return []

        raw_results = self.pipe(text)
        merged = self._merge_subwords_and_adjacent(raw_results, text)

        entities: List[RawEntity] = []
        dosages: List[Tuple[str, int, int]] = []

        for item in merged:
            group = item["entity_group"]
            word = item["word"].strip(" ,.;:")
            if len(word) < 2:
                continue

            if group == "Dosage":
                dosages.append((word, item["start"], item["end"]))
                continue

            mapped_type = LABEL_MAP.get(group)
            if not mapped_type:
                continue

            entities.append(
                RawEntity(
                    type=mapped_type,
                    text=word,
                    start=item["start"],
                    end=item["end"],
                    confidence=round(float(item["score"]), 4),
                    negated=self._is_negated(text, item["start"]),
                )
            )

        self._attach_dosages(entities, dosages)

        # Rule 1: ALLERGY extraction
        for pattern in ALLERGY_PATTERNS:
            for match in pattern.finditer(text):
                span_text = match.group(1).strip(" ,.;:")
                if not span_text or span_text.lower() in {"none", "nkda", "no known drug allergies"}:
                    continue
                s, e = match.start(1), match.end(1)
                if not self._overlaps(entities, s, e, target_type="ALLERGY"):
                    entities.append(
                        RawEntity(
                            type="ALLERGY",
                            text=span_text,
                            start=s,
                            end=e,
                            confidence=0.9,
                            negated=self._is_negated(text, match.start()),
                        )
                    )

        # Rule 2: TREATMENT recommendations from clinical cues
        for match in TREATMENT_CUE_PATTERN.finditer(text):
            span_text = match.group(1).strip(" ,.;:")
            if len(span_text) < 3:
                continue
            s, e = match.start(1), match.end(1)
            if not self._overlaps(entities, s, e, target_type="TREATMENT"):
                entities.append(
                    RawEntity(
                        type="TREATMENT",
                        text=span_text,
                        start=s,
                        end=e,
                        confidence=0.85,
                        negated=self._is_negated(text, match.start()),
                    )
                )

        # Sort by appearance in text
        entities.sort(key=lambda ent: ent.start)
        return entities

    @staticmethod
    def _overlaps(
        entities: List[RawEntity], start: int, end: int, target_type: str
    ) -> bool:
        for ent in entities:
            if ent.type == target_type and not (end <= ent.start or start >= ent.end):
                return True
        return False
