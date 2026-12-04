"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  GitBranch,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  ENTITY_COLORS,
  EntityRow,
  EntityType,
  NoteRow,
  RelationRow,
} from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

interface TextSegment {
  text: string;
  entity?: EntityRow;
}

function buildHighlightedSegments(
  ocrText: string,
  entities: EntityRow[]
): TextSegment[] {
  if (!ocrText || entities.length === 0) {
    return [{ text: ocrText }];
  }

  interface MatchSpan {
    start: number;
    end: number;
    entity: EntityRow;
  }

  const spans: MatchSpan[] = [];
  const lowerOcr = ocrText.toLowerCase();

  for (const ent of entities) {
    const needle = ent.text.trim().toLowerCase();
    if (!needle) continue;
    let searchFrom = 0;
    while (searchFrom < lowerOcr.length) {
      const idx = lowerOcr.indexOf(needle, searchFrom);
      if (idx === -1) break;
      spans.push({ start: idx, end: idx + needle.length, entity: ent });
      searchFrom = idx + needle.length;
    }
  }

  // Sort by start position, then longest match first
  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  // Deduplicate overlapping spans
  const nonOverlapping: MatchSpan[] = [];
  let cursor = 0;
  for (const sp of spans) {
    if (sp.start >= cursor) {
      nonOverlapping.push(sp);
      cursor = sp.end;
    }
  }

  const segments: TextSegment[] = [];
  let pos = 0;
  for (const sp of nonOverlapping) {
    if (sp.start > pos) {
      segments.push({ text: ocrText.slice(pos, sp.start) });
    }
    segments.push({
      text: ocrText.slice(sp.start, sp.end),
      entity: sp.entity,
    });
    pos = sp.end;
  }
  if (pos < ocrText.length) {
    segments.push({ text: ocrText.slice(pos) });
  }

  return segments;
}

const LEGEND_TYPES: EntityType[] = [
  "DISEASE",
  "SYMPTOM",
  "MEDICATION",
  "ALLERGY",
  "TREATMENT",
];

export default function NoteDetailPage() {
  const params = useParams<{ id: string }>();
  const noteId = params?.id;

  const [note, setNote] = useState<NoteRow | null>(null);
  const [entities, setEntities] = useState<EntityRow[]>([]);
  const [relations, setRelations] = useState<RelationRow[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNote = useCallback(async () => {
    if (!noteId) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const [noteRes, entRes, relRes] = await Promise.all([
        supabase
          .from("notes")
          .select("id, image_path, ocr_text, status, error, created_at")
          .eq("id", noteId)
          .single(),
        supabase
          .from("entities")
          .select(
            "id, note_id, type, text, negated, dose, code_system, code, preferred_term, confidence"
          )
          .eq("note_id", noteId),
        supabase
          .from("relations")
          .select("id, note_id, head, relation_type, tail")
          .eq("note_id", noteId),
      ]);

      if (noteRes.error || !noteRes.data) {
        throw new Error(noteRes.error?.message || "Clinical note not found.");
      }

      const noteData = noteRes.data as NoteRow;
      setNote(noteData);
      setEntities((entRes.data as EntityRow[]) ?? []);
      setRelations((relRes.data as RelationRow[]) ?? []);

      if (noteData.image_path) {
        const { data: pub } = supabase.storage
          .from("notes")
          .getPublicUrl(noteData.image_path);
        setImageUrl(pub.publicUrl);
      } else {
        setImageUrl(null);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load clinical note."
      );
    } finally {
      setLoading(false);
    }
  }, [noteId]);

  useEffect(() => {
    void loadNote();
  }, [loadNote]);

  const handleRetry = async () => {
    if (!noteId) return;
    setRetrying(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Retry failed.");
      }
      await loadNote();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetrying(false);
    }
  };

  const segments = useMemo(
    () => buildHighlightedSegments(note?.ocr_text ?? "", entities),
    [note?.ocr_text, entities]
  );

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="mb-6 h-6 w-36 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl border bg-white lg:col-span-5" />
          <div className="h-96 animate-pulse rounded-xl border bg-white lg:col-span-7" />
        </div>
      </main>
    );
  }

  if (errorMsg && !note) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-red-600" />
          <h1 className="mt-3 text-lg font-semibold text-red-900">
            Note unavailable
          </h1>
          <p className="mt-1 text-sm text-red-700">{errorMsg}</p>
          <Link
            href="/dashboard"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>
        </div>
      </main>
    );
  }

  if (!note) return null;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              Clinical Note Analysis
            </h1>
            <p className="text-xs text-slate-500">
              Uploaded {new Date(note.created_at).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium capitalize",
              note.status === "done"
                ? "border-emerald-200 bg-emerald-100 text-emerald-800"
                : note.status === "failed"
                  ? "border-red-200 bg-red-100 text-red-800"
                  : "border-amber-200 bg-amber-100 text-amber-800"
            )}
          >
            {note.status}
          </span>
          {(note.status === "failed" || note.status === "processing") && (
            <button
              type="button"
              disabled={retrying}
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {retrying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Retry Analysis
            </button>
          )}
        </div>
      </div>

      {(note.error || errorMsg) && (
        <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <p className="font-medium">Analysis Error</p>
            <p className="mt-0.5 text-xs text-red-700">
              {errorMsg || note.error}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Uploaded Note Image */}
        <section className="rounded-xl border bg-white p-5 shadow-sm lg:col-span-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Original Note Image
          </h2>
          {imageUrl ? (
            <div className="overflow-hidden rounded-lg border bg-slate-50 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Uploaded clinical note"
                className="mx-auto max-h-[600px] w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed text-sm text-slate-500">
              No image available.
            </div>
          )}
        </section>

        {/* Right: Highlighted OCR, Entities Table, Relations */}
        <div className="space-y-6 lg:col-span-7">
          {/* Highlighted OCR Text */}
          <section className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Extracted OCR Text &amp; Entities
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {LEGEND_TYPES.map((t) => (
                  <span
                    key={t}
                    className={cn(
                      "rounded border px-2 py-0.5 font-medium",
                      ENTITY_COLORS[t].badge
                    )}
                  >
                    {ENTITY_COLORS[t].label}
                  </span>
                ))}
                <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-slate-700 line-through">
                  Negated
                </span>
              </div>
            </div>

            {note.ocr_text ? (
              <div className="whitespace-pre-wrap rounded-lg border bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
                {segments.map((seg, i) =>
                  seg.entity ? (
                    <span
                      key={i}
                      title={`${seg.entity.type}${seg.entity.negated ? " (Negated)" : ""}${
                        seg.entity.preferred_term
                          ? ` • ${seg.entity.preferred_term}`
                          : ""
                      }`}
                      className={cn(
                        "mx-0.5 inline rounded px-1 py-0.5 font-medium",
                        ENTITY_COLORS[seg.entity.type].highlight,
                        seg.entity.negated && "line-through opacity-70"
                      )}
                    >
                      {seg.text}
                    </span>
                  ) : (
                    <Fragment key={i}>{seg.text}</Fragment>
                  )
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-slate-500">
                No OCR text extracted yet.
              </div>
            )}
          </section>

          {/* Entity Table */}
          <section className="rounded-xl border bg-white shadow-sm">
            <div className="border-b px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Extracted Entities ({entities.length})
              </h2>
            </div>
            {entities.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No clinical entities detected in this note.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Mention</th>
                      <th className="px-4 py-3 font-medium">Dose</th>
                      <th className="px-4 py-3 font-medium">Terminology</th>
                      <th className="px-4 py-3 font-medium">Preferred Term</th>
                      <th className="px-4 py-3 text-right font-medium">Conf.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {entities.map((ent) => (
                      <tr key={ent.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              "inline-flex rounded border px-2 py-0.5 text-xs font-medium",
                              ENTITY_COLORS[ent.type].badge
                            )}
                          >
                            {ENTITY_COLORS[ent.type].label}
                          </span>
                        </td>
                        <td
                          className={cn(
                            "px-4 py-3 font-medium text-slate-900",
                            ent.negated && "text-slate-500 line-through"
                          )}
                        >
                          {ent.text}
                          {ent.negated && (
                            <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 no-underline">
                              Negated
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {ent.dose || "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">
                          {ent.code_system && ent.code
                            ? `${ent.code_system}: ${ent.code}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {ent.preferred_term || "—"}
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-slate-600">
                          {ent.confidence != null
                            ? `${Math.round(ent.confidence * 100)}%`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Relations List */}
          <section className="rounded-xl border bg-white p-5 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
              <GitBranch className="h-4 w-4 text-slate-500" />
              <span>Extracted Relations ({relations.length})</span>
            </h2>
            {relations.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-slate-500">
                No clinical relations extracted for this note.
              </div>
            ) : (
              <ul className="space-y-2">
                {relations.map((rel) => (
                  <li
                    key={rel.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium text-slate-900">{rel.head}</span>
                    <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                      {rel.relation_type}
                      <ArrowRight className="h-3 w-3" />
                    </span>
                    <span className="font-medium text-slate-900">{rel.tail}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
