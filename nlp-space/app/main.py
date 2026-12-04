import os
from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.ner import ClinicalNER
from app.ocr import extract_text_from_image_bytes
from app.relations import extract_relations
from app.schemas import AnalyzeResponse, EntityOut, HealthResponse
from app.terminology import TerminologyMapper

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

ner_engine: Optional[ClinicalNER] = None
terminology_mapper: Optional[TerminologyMapper] = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Load the NER model and terminology dictionary once at startup."""
    global ner_engine, terminology_mapper
    ner_engine = ClinicalNER()
    terminology_mapper = TerminologyMapper()
    yield


def _get_allowed_origins() -> List[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "*")
    origins = [o.strip() for o in raw.split(",") if o.strip()]
    return origins or ["*"]


app = FastAPI(
    title="ClinicalLens NLP Space",
    version="0.1.0",
    description="OCR, Biomedical NER, Relation Extraction, and Clinical Terminology Mapping.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse, tags=["health"])
async def health_check() -> HealthResponse:
    """Return service and model readiness status."""
    return HealthResponse(
        status="ok",
        service="clinicallens-nlp-space",
        model_loaded=ner_engine is not None,
    )


@app.post("/analyze", response_model=AnalyzeResponse, tags=["nlp"])
async def analyze_clinical_note(file: UploadFile = File(...)) -> AnalyzeResponse:
    """Run OCR, NER + rules, relation extraction, and terminology mapping on an uploaded image."""
    if ner_engine is None or terminology_mapper is None:
        raise HTTPException(status_code=503, detail="NLP models are still initializing.")

    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type '{file.content_type}'. Please upload an image file.",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if len(image_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds the maximum allowed size of 10 MB.",
        )

    try:
        ocr_text = extract_text_from_image_bytes(image_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"OCR processing failed: {exc}") from exc

    raw_entities = ner_engine.extract(ocr_text)
    relations = extract_relations(ocr_text, raw_entities)

    mapped_entities: List[EntityOut] = []
    for ent in raw_entities:
        code_system, code, preferred_term = terminology_mapper.map_entity(
            ent.text, ent.type
        )
        mapped_entities.append(
            EntityOut(
                type=ent.type,  # type: ignore[arg-type]
                text=ent.text,
                negated=ent.negated,
                dose=ent.dose,
                code_system=code_system,
                code=code,
                preferred_term=preferred_term,
                confidence=ent.confidence,
            )
        )

    return AnalyzeResponse(
        ocr_text=ocr_text,
        entities=mapped_entities,
        relations=relations,
    )
