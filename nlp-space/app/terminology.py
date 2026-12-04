import json
import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from rapidfuzz import fuzz

ABBREVIATIONS: Dict[str, str] = {
    "htn": "hypertension",
    "dm": "diabetes mellitus",
    "t2dm": "type 2 diabetes mellitus",
    "t1dm": "type 1 diabetes mellitus",
    "sob": "shortness of breath",
    "bd": "twice daily",
    "bid": "twice daily",
    "od": "once daily",
    "qd": "once daily",
    "tid": "three times daily",
    "qid": "four times daily",
    "cad": "coronary artery disease",
    "chf": "congestive heart failure",
    "copd": "chronic obstructive pulmonary disease",
    "gerd": "gastroesophageal reflux disease",
    "uti": "urinary tract infection",
    "ckd": "chronic kidney disease",
    "aki": "acute kidney injury",
    "afib": "atrial fibrillation",
    "cva": "cerebrovascular accident",
    "dvt": "deep vein thrombosis",
    "pe": "pulmonary embolism",
    "uri": "upper respiratory tract infection",
    "pcn": "penicillin",
    "asa": "aspirin",
    "hctz": "hydrochlorothiazide",
    "apap": "acetaminophen",
}

DEFAULT_TERMINOLOGY_PATH = Path("/app/terminology.json")
FALLBACK_TERMINOLOGY_PATH = Path(__file__).resolve().parent.parent / "terminology.json"


def _normalize_text(text: str) -> str:
    """Lowercase, strip punctuation, and expand common clinical abbreviations."""
    cleaned = re.sub(r"[^a-z0-9\s\-/]", " ", text.lower()).strip()
    tokens = cleaned.split()
    expanded = [ABBREVIATIONS.get(tok, tok) for tok in tokens]
    return " ".join(expanded)


class TerminologyMapper:
    """Maps extracted clinical entity text to standard terminology codes."""

    def __init__(self, json_path: Optional[Path] = None) -> None:
        path = json_path or (
            DEFAULT_TERMINOLOGY_PATH
            if DEFAULT_TERMINOLOGY_PATH.exists()
            else FALLBACK_TERMINOLOGY_PATH
        )
        with open(path, "r", encoding="utf-8") as f:
            raw_entries: List[dict] = json.load(f)

        self.by_type: Dict[str, List[dict]] = {}
        self.exact_lookup: Dict[str, Dict[str, dict]] = {}

        for entry in raw_entries:
            etype = entry["type"]
            self.by_type.setdefault(etype, []).append(entry)
            lookup = self.exact_lookup.setdefault(etype, {})

            pref_norm = _normalize_text(entry["preferred_term"])
            lookup[pref_norm] = entry
            for syn in entry.get("synonyms", []):
                lookup[_normalize_text(syn)] = entry

    def map_entity(
        self, text: str, entity_type: str, threshold: int = 85
    ) -> Tuple[Optional[str], Optional[str], Optional[str]]:
        """Return (code_system, code, preferred_term) for an entity, or (None, None, None)."""
        norm = _normalize_text(text)
        if not norm:
            return None, None, None

        # 1. Exact match after abbreviation normalization
        exact = self.exact_lookup.get(entity_type, {}).get(norm)
        if exact:
            return exact["code_system"], exact["code"], exact["preferred_term"]

        # 2. Fuzzy match within the same entity type using RapidFuzz token_set_ratio
        best_score = 0.0
        best_entry: Optional[dict] = None
        for candidate_text, entry in self.exact_lookup.get(entity_type, {}).items():
            score = fuzz.token_set_ratio(norm, candidate_text)
            if score >= threshold and score > best_score:
                best_score = score
                best_entry = entry

        if best_entry:
            return (
                best_entry["code_system"],
                best_entry["code"],
                best_entry["preferred_term"],
            )

        return None, None, None
