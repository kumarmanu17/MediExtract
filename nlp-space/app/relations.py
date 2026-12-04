import re
from typing import List, Set, Tuple
from app.ner import RawEntity
from app.schemas import RelationOut

SENTENCE_SPLIT_RE = re.compile(r"[^.!?\n]+[.!?\n]?")

TREATS_CUES = re.compile(r"\b(?:for|treat|treats|manage|control|prescribed|started|given)\b", re.IGNORECASE)
CAUSES_CUES = re.compile(r"\b(?:with|presenting|causes|causing|leading\s+to|associated\s+with|due\s+to)\b", re.IGNORECASE)
RECOMMEND_CUES = re.compile(r"\b(?:advised|recommend|recommended|for|follow[\s\-]?up|avoid|start)\b", re.IGNORECASE)


def _sentence_spans(text: str) -> List[Tuple[int, int, str]]:
    spans: List[Tuple[int, int, str]] = []
    for match in SENTENCE_SPLIT_RE.finditer(text):
        sent = match.group(0).strip()
        if sent:
            spans.append((match.start(), match.end(), sent))
    return spans


def extract_relations(text: str, entities: List[RawEntity]) -> List[RelationOut]:
    """Extract clinical relations by sentence proximity and cues, skipping negated entities."""
    active_entities = [e for e in entities if not e.negated]
    if not active_entities:
        return []

    sentences = _sentence_spans(text)
    relations: List[RelationOut] = []
    seen: Set[Tuple[str, str, str]] = set()

    def add_rel(head: str, rel_type: str, tail: str) -> None:
        key = (head.lower(), rel_type, tail.lower())
        if key not in seen and head.lower() != tail.lower():
            seen.add(key)
            relations.append(
                RelationOut(head=head, relation_type=rel_type, tail=tail)  # type: ignore[arg-type]
            )

    for s_start, s_end, s_text in sentences:
        in_sent = [
            e for e in active_entities if e.start >= s_start and e.end <= s_end
        ]
        if not in_sent:
            continue

        meds = [e for e in in_sent if e.type == "MEDICATION"]
        diseases = [e for e in in_sent if e.type == "DISEASE"]
        symptoms = [e for e in in_sent if e.type == "SYMPTOM"]
        allergies = [e for e in in_sent if e.type == "ALLERGY"]
        treatments = [e for e in in_sent if e.type == "TREATMENT"]

        # 1. MEDICATION TREATS DISEASE / SYMPTOM
        if meds and (diseases or symptoms):
            has_cue = bool(TREATS_CUES.search(s_text)) or len(meds) == 1
            if has_cue:
                for m in meds:
                    for d in diseases:
                        add_rel(m.text, "TREATS", d.text)
                    for sym in symptoms:
                        add_rel(m.text, "TREATS", sym.text)

        # 2. DISEASE CAUSES_SYMPTOM SYMPTOM
        if diseases and symptoms:
            if CAUSES_CUES.search(s_text) or len(diseases) == 1:
                for d in diseases:
                    for sym in symptoms:
                        add_rel(d.text, "CAUSES_SYMPTOM", sym.text)

        # 3. ALLERGY ALLERGIC_TO MEDICATION
        for al in allergies:
            if meds:
                for m in meds:
                    add_rel(al.text, "ALLERGIC_TO", m.text)
            else:
                # Allergy text itself often names the medication (e.g., "allergic to Penicillin")
                add_rel(al.text, "ALLERGIC_TO", al.text)

        # 4. TREATMENT RECOMMENDED_FOR DISEASE
        if treatments and diseases:
            if RECOMMEND_CUES.search(s_text) or len(diseases) == 1:
                for tr in treatments:
                    for d in diseases:
                        add_rel(tr.text, "RECOMMENDED_FOR", d.text)

    return relations
