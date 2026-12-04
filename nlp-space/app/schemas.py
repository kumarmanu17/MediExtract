from typing import List, Literal, Optional
from pydantic import BaseModel, Field

EntityType = Literal["DISEASE", "SYMPTOM", "MEDICATION", "ALLERGY", "TREATMENT"]
RelationType = Literal["TREATS", "CAUSES_SYMPTOM", "ALLERGIC_TO", "RECOMMENDED_FOR"]


class EntityOut(BaseModel):
    """Extracted and normalized clinical entity."""

    type: EntityType
    text: str
    negated: bool = False
    dose: Optional[str] = None
    code_system: Optional[str] = None
    code: Optional[str] = None
    preferred_term: Optional[str] = None
    confidence: float = Field(..., ge=0.0, le=1.0)


class RelationOut(BaseModel):
    """Extracted clinical relation between two non-negated entities."""

    head: str
    relation_type: RelationType
    tail: str


class AnalyzeResponse(BaseModel):
    """Response payload for POST /analyze."""

    ocr_text: str
    entities: List[EntityOut]
    relations: List[RelationOut]


class HealthResponse(BaseModel):
    """Response payload for GET /health."""

    status: str
    service: str
    model_loaded: bool
