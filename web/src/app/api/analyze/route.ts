import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const AnalyzeRequestSchema = z.object({
  noteId: z.string().uuid("noteId must be a valid UUID"),
});

const NlpEntitySchema = z.object({
  type: z.enum(["DISEASE", "SYMPTOM", "MEDICATION", "ALLERGY", "TREATMENT"]),
  text: z.string().min(1),
  negated: z.boolean().default(false),
  dose: z.string().nullable().optional(),
  code_system: z.string().nullable().optional(),
  code: z.string().nullable().optional(),
  preferred_term: z.string().nullable().optional(),
  confidence: z.number().nullable().optional(),
});

const NlpRelationSchema = z.object({
  head: z.string().min(1),
  relation_type: z.string().min(1),
  tail: z.string().min(1),
});

const NlpResponseSchema = z.object({
  ocr_text: z.string(),
  entities: z.array(NlpEntitySchema),
  relations: z.array(NlpRelationSchema),
});

async function markNoteFailed(noteId: string, errorMessage: string): Promise<void> {
  try {
    const supabase = getSupabaseServerClient();
    await supabase
      .from("notes")
      .update({ status: "failed", error: errorMessage })
      .eq("id", noteId);
  } catch {
    // Best-effort status update
  }
}

export async function POST(req: NextRequest) {
  let noteId: string | null = null;

  try {
    const body: unknown = await req.json();
    const parsedBody = AnalyzeRequestSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: parsedBody.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    noteId = parsedBody.data.noteId;
    const nlpServiceUrl = process.env.NLP_SERVICE_URL?.replace(/\/+$/, "");
    if (!nlpServiceUrl) {
      await markNoteFailed(noteId, "NLP_SERVICE_URL is not configured on the server.");
      return NextResponse.json(
        { error: "NLP_SERVICE_URL is not configured on the server." },
        { status: 500 }
      );
    }

    const supabase = getSupabaseServerClient();

    // Mark as processing when starting/retrying
    const { data: note, error: noteError } = await supabase
      .from("notes")
      .select("id, image_path")
      .eq("id", noteId)
      .single();

    if (noteError || !note) {
      return NextResponse.json({ error: "Note not found." }, { status: 404 });
    }

    if (!note.image_path) {
      await markNoteFailed(noteId, "Note has no associated image_path.");
      return NextResponse.json(
        { error: "Note has no associated image_path." },
        { status: 400 }
      );
    }

    await supabase
      .from("notes")
      .update({ status: "processing", error: null })
      .eq("id", noteId);

    // Download image from Supabase 'notes' bucket
    const { data: imageBlob, error: downloadError } = await supabase.storage
      .from("notes")
      .download(note.image_path);

    if (downloadError || !imageBlob) {
      const msg = downloadError?.message ?? "Failed to download note image from storage.";
      await markNoteFailed(noteId, msg);
      return NextResponse.json({ error: msg }, { status: 502 });
    }

    // Forward image to NLP service
    const formData = new FormData();
    const filename = note.image_path.split("/").pop() || "note.png";
    formData.append("file", imageBlob, filename);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 85_000);

    let nlpRes: Response;
    try {
      nlpRes = await fetch(`${nlpServiceUrl}/analyze`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!nlpRes.ok) {
      const errText = await nlpRes.text().catch(() => nlpRes.statusText);
      const msg = `NLP service returned ${nlpRes.status}: ${errText}`;
      await markNoteFailed(noteId, msg);
      return NextResponse.json({ error: msg }, { status: 502 });
    }

    const rawJson: unknown = await nlpRes.json();
    const parsedNlp = NlpResponseSchema.safeParse(rawJson);
    if (!parsedNlp.success) {
      const msg = `Invalid NLP response format: ${parsedNlp.error.issues[0]?.message ?? "schema mismatch"}`;
      await markNoteFailed(noteId, msg);
      return NextResponse.json({ error: msg }, { status: 502 });
    }

    const { ocr_text, entities, relations } = parsedNlp.data;

    // Clear previous entities/relations in case of retry
    await supabase.from("entities").delete().eq("note_id", noteId);
    await supabase.from("relations").delete().eq("note_id", noteId);

    if (entities.length > 0) {
      const entityRows = entities.map((e) => ({
        note_id: noteId,
        type: e.type,
        text: e.text,
        negated: e.negated,
        dose: e.dose ?? null,
        code_system: e.code_system ?? null,
        code: e.code ?? null,
        preferred_term: e.preferred_term ?? null,
        confidence: e.confidence ?? null,
      }));
      const { error: entErr } = await supabase.from("entities").insert(entityRows);
      if (entErr) {
        await markNoteFailed(noteId, `Failed to save entities: ${entErr.message}`);
        return NextResponse.json({ error: entErr.message }, { status: 500 });
      }
    }

    if (relations.length > 0) {
      const relationRows = relations.map((r) => ({
        note_id: noteId,
        head: r.head,
        relation_type: r.relation_type,
        tail: r.tail,
      }));
      const { error: relErr } = await supabase.from("relations").insert(relationRows);
      if (relErr) {
        await markNoteFailed(noteId, `Failed to save relations: ${relErr.message}`);
        return NextResponse.json({ error: relErr.message }, { status: 500 });
      }
    }

    const { error: updateErr } = await supabase
      .from("notes")
      .update({
        ocr_text,
        status: "done",
        error: null,
      })
      .eq("id", noteId);

    if (updateErr) {
      await markNoteFailed(noteId, `Failed to update note status: ${updateErr.message}`);
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({
      noteId,
      status: "done",
      entitiesCount: entities.length,
      relationsCount: relations.length,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "NLP service timed out (the Space may still be waking up). Please retry."
        : err instanceof Error
          ? err.message
          : "Unexpected error analyzing note.";

    if (noteId) {
      await markNoteFailed(noteId, message);
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
