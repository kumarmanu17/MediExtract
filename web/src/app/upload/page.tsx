"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  FileImage,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

type UploadPhase = "idle" | "uploading" | "analyzing" | "error";

export default function UploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

  const handleSelectedFile = useCallback((selected: File | null) => {
    setErrorMsg(null);
    setActiveNoteId(null);
    setPhase("idle");

    if (!selected) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }

    if (!selected.type.startsWith("image/")) {
      setErrorMsg("Please select a valid image file (PNG, JPG, or WEBP).");
      return;
    }

    if (selected.size > MAX_FILE_SIZE_BYTES) {
      setErrorMsg("Image exceeds the 10 MB size limit.");
      return;
    }

    setFile(selected);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(selected);
    });
  }, []);

  const runAnalysis = async (noteId: string) => {
    setPhase("analyzing");
    setErrorMsg(null);

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteId }),
      });

      const data = (await res.json()) as { error?: string; noteId?: string };
      if (!res.ok) {
        throw new Error(data.error || `Analysis failed with status ${res.status}`);
      }

      router.push(`/notes/${noteId}`);
    } catch (err: unknown) {
      setPhase("error");
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to analyze clinical note."
      );
    }
  };

  const handleUploadAndAnalyze = async () => {
    if (!file) return;
    setErrorMsg(null);
    setPhase("uploading");

    try {
      const supabase = getSupabaseBrowserClient();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${crypto.randomUUID()}-${safeName}`;

      const { error: uploadErr } = await supabase.storage
        .from("notes")
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadErr) {
        throw new Error(`Storage upload failed: ${uploadErr.message}`);
      }

      const { data: insertedNote, error: insertErr } = await supabase
        .from("notes")
        .insert({
          image_path: storagePath,
          status: "processing",
        })
        .select("id")
        .single();

      if (insertErr || !insertedNote) {
        throw new Error(
          insertErr?.message || "Failed to create note record in Supabase."
        );
      }

      setActiveNoteId(insertedNote.id);
      await runAnalysis(insertedNote.id);
    } catch (err: unknown) {
      setPhase("error");
      setErrorMsg(
        err instanceof Error ? err.message : "Unexpected error during upload."
      );
    }
  };

  const isBusy = phase === "uploading" || phase === "analyzing";

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Upload Clinical Note Image
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload a synthetic clinical note image (PNG, JPG, WEBP up to 10 MB) to run OCR,
          NER, relation extraction, and terminology mapping.
        </p>
      </div>

      <div className="rounded-xl border bg-white p-6 shadow-sm">
        {/* Drag-and-drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (isBusy) return;
            const dropped = e.dataTransfer.files?.[0] ?? null;
            handleSelectedFile(dropped);
          }}
          onClick={() => {
            if (!isBusy) fileInputRef.current?.click();
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors",
            isDragging
              ? "border-blue-500 bg-blue-50"
              : "border-slate-300 hover:border-slate-400 hover:bg-slate-50",
            isBusy && "pointer-events-none opacity-60"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleSelectedFile(e.target.files?.[0] ?? null)}
          />
          <UploadCloud className="h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-800">
            Drag and drop your clinical note image here, or click to browse
          </p>
          <p className="mt-1 text-xs text-slate-500">
            PNG, JPG, or WEBP • Max 10 MB • Synthetic notes only
          </p>
        </div>

        {/* Image preview */}
        {file && previewUrl && (
          <div className="mt-6 rounded-lg border bg-slate-50 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <FileImage className="h-4 w-4 text-blue-600" />
                <span className="truncate">{file.name}</span>
                <span className="text-xs text-slate-500">
                  ({(file.size / 1024).toFixed(1)} KB)
                </span>
              </div>
              {!isBusy && (
                <button
                  type="button"
                  onClick={() => handleSelectedFile(null)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                  aria-label="Remove image"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="max-h-96 overflow-auto rounded border bg-white p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Clinical note preview"
                className="mx-auto max-h-80 object-contain"
              />
            </div>
          </div>
        )}

        {/* Loading state */}
        {isBusy && (
          <div className="mt-6 flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-blue-600" />
            <div>
              <p className="font-medium">
                {phase === "uploading"
                  ? "Uploading image to Supabase Storage..."
                  : "Analyzing clinical note with NLP pipeline..."}
              </p>
              {phase === "analyzing" && (
                <p className="mt-1 text-xs text-blue-700">
                  The first call may take 30–60 seconds while the Hugging Face Space
                  wakes up from sleep. Please keep this tab open.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Error state with Retry */}
        {errorMsg && (
          <div className="mt-6 flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="font-medium">Processing failed</p>
                <p className="mt-0.5 text-xs text-red-700">{errorMsg}</p>
              </div>
            </div>
            {activeNoteId && (
              <button
                type="button"
                onClick={() => runAnalysis(activeNoteId)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Analysis
              </button>
            )}
          </div>
        )}

        {/* Primary action */}
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={!file || isBusy}
            onClick={handleUploadAndAnalyze}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <UploadCloud className="h-4 w-4" />
                <span>Upload &amp; Analyze</span>
              </>
            )}
          </button>
        </div>
      </div>
    </main>
  );
}
