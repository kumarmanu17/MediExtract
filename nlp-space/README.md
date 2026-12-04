---
title: ClinicalLens NLP
emoji: 🩺
colorFrom: blue
colorTo: teal
sdk: docker
app_port: 7860
---

# ClinicalLens NLP Service

> **Demo only - use synthetic notes, not real patient data.**

FastAPI service for extracting structured clinical information from clinical note images:

1. **OCR** — OpenCV preprocessing (grayscale, denoise, adaptive/Otsu thresholding) + Tesseract OCR.
2. **Named Entity Recognition (NER)** — `d4data/biomedical-ner-all` with subword merging, dosage attachment, and clinical rules (allergies, treatment recommendations, negation detection).
3. **Relation Extraction** — Sentence-level clinical relation extraction (`TREATS`, `CAUSES_SYMPTOM`, `ALLERGIC_TO`, `RECOMMENDED_FOR`).
4. **Terminology Mapping** — Abbreviation normalization + exact & RapidFuzz (`token_set_ratio >= 85`) matching to ICD-10, SNOMED-CT, and RxNorm codes.

## Endpoints

- `GET /health` — Service health & model readiness check.
- `POST /analyze` — Accepts an image file (max 10 MB) and returns `{ ocr_text, entities, relations }`.
