"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  FileText,
  Pill,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  Upload,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  ENTITY_COLORS,
  EntityRow,
  EntityType,
  NoteRow,
} from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

const ENTITY_TYPES: EntityType[] = [
  "DISEASE",
  "SYMPTOM",
  "MEDICATION",
  "ALLERGY",
  "TREATMENT",
];

function StatusBadge({ status }: { status: NoteRow["status"] }) {
  const styles =
    status === "done"
      ? "bg-emerald-100 text-emerald-800 border-emerald-200"
      : status === "failed"
        ? "bg-red-100 text-red-800 border-red-200"
        : "bg-amber-100 text-amber-800 border-amber-200";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize",
        styles
      )}
    >
      {status}
    </span>
  );
}

export default function DashboardPage() {
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [entities, setEntities] = useState<EntityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);

    try {
      const supabase = getSupabaseBrowserClient();

      const [notesRes, entitiesRes] = await Promise.all([
        supabase
          .from("notes")
          .select("id, image_path, ocr_text, status, error, created_at")
          .order("created_at", { ascending: false }),
        supabase
          .from("entities")
          .select(
            "id, note_id, type, text, negated, dose, code_system, code, preferred_term, confidence"
          ),
      ]);

      if (notesRes.error) throw new Error(notesRes.error.message);
      if (entitiesRes.error) throw new Error(entitiesRes.error.message);

      setNotes((notesRes.data as NoteRow[]) ?? []);
      setEntities((entitiesRes.data as EntityRow[]) ?? []);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load dashboard data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const uniqueDiseases = new Set<string>();
    const uniqueMedications = new Set<string>();
    let allergyCount = 0;

    const typeCounts: Record<EntityType, number> = {
      DISEASE: 0,
      SYMPTOM: 0,
      MEDICATION: 0,
      ALLERGY: 0,
      TREATMENT: 0,
    };

    const topMap = new Map<
      string,
      { name: string; count: number; type: "DISEASE" | "MEDICATION" }
    >();

    const entityCountByNote = new Map<string, number>();

    for (const ent of entities) {
      typeCounts[ent.type] = (typeCounts[ent.type] || 0) + 1;
      entityCountByNote.set(
        ent.note_id,
        (entityCountByNote.get(ent.note_id) ?? 0) + 1
      );

      if (ent.negated) continue;

      const canonical = (ent.preferred_term || ent.text).trim();
      const key = `${ent.type}::${canonical.toLowerCase()}`;

      if (ent.type === "DISEASE") {
        uniqueDiseases.add(canonical.toLowerCase());
        const existing = topMap.get(key);
        topMap.set(key, {
          name: canonical,
          count: (existing?.count ?? 0) + 1,
          type: "DISEASE",
        });
      } else if (ent.type === "MEDICATION") {
        uniqueMedications.add(canonical.toLowerCase());
        const existing = topMap.get(key);
        topMap.set(key, {
          name: canonical,
          count: (existing?.count ?? 0) + 1,
          type: "MEDICATION",
        });
      } else if (ent.type === "ALLERGY") {
        allergyCount += 1;
      }
    }

    const donutData = ENTITY_TYPES.map((type) => ({
      name: ENTITY_COLORS[type].label,
      type,
      value: typeCounts[type],
      color: ENTITY_COLORS[type].hex,
    })).filter((d) => d.value > 0);

    const topTenData = Array.from(topMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      totalNotes: notes.length,
      totalEntities: entities.length,
      uniqueDiseases: uniqueDiseases.size,
      uniqueMedications: uniqueMedications.size,
      allergyCount,
      donutData,
      topTenData,
      entityCountByNote,
    };
  }, [notes, entities]);

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="mb-6 h-8 w-48 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border bg-white p-5"
            />
          ))}
        </div>
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-80 animate-pulse rounded-xl border bg-white" />
          <div className="h-80 animate-pulse rounded-xl border bg-white" />
        </div>
      </main>
    );
  }

  if (errorMsg) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-red-600" />
          <h2 className="mt-3 text-lg font-semibold text-red-900">
            Unable to load dashboard
          </h2>
          <p className="mt-1 text-sm text-red-700">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (notes.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border bg-white p-10 shadow-sm">
          <FileText className="mx-auto h-12 w-12 text-slate-400" />
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            No clinical notes analyzed yet
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Upload a synthetic clinical note image to extract diseases, symptoms,
            medications, allergies, and treatment recommendations.
          </p>
          <Link
            href="/upload"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" />
            Upload First Note
          </Link>
        </div>
      </main>
    );
  }

  const kpis = [
    {
      label: "Total Notes",
      value: metrics.totalNotes,
      icon: FileText,
      color: "text-slate-700 bg-slate-100",
    },
    {
      label: "Total Entities",
      value: metrics.totalEntities,
      icon: Activity,
      color: "text-indigo-700 bg-indigo-100",
    },
    {
      label: "Unique Diseases",
      value: metrics.uniqueDiseases,
      icon: Stethoscope,
      color: "text-red-700 bg-red-100",
    },
    {
      label: "Unique Medications",
      value: metrics.uniqueMedications,
      icon: Pill,
      color: "text-blue-700 bg-blue-100",
    },
    {
      label: "Allergies",
      value: metrics.allergyCount,
      icon: ShieldAlert,
      color: "text-purple-700 bg-purple-100",
    },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            ClinicalLens Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live clinical entity &amp; terminology analytics from Supabase.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <Link
            href="/upload"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" />
            Upload Note
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map(({ label, value, icon: Icon, color }) => (
          <div
            key={label}
            className="rounded-xl border bg-white p-5 shadow-sm transition-shadow hover:shadow"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                {label}
              </span>
              <span className={cn("rounded-lg p-2", color)}>
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </section>

      {/* Charts */}
      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Donut Chart: Entities by Type */}
        <div className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Entities by Type
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Distribution across extracted clinical categories
          </p>
          {metrics.donutData.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-sm text-slate-500">
              No entities extracted yet.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={metrics.donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={95}
                    paddingAngle={3}
                  >
                    {metrics.donutData.map((entry) => (
                      <Cell key={entry.type} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Bar Chart: Top 10 Diseases & Medications */}
        <div className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Top 10 Diseases &amp; Medications
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Non-negated mentions normalized by preferred clinical term
          </p>
          {metrics.topTenData.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-sm text-slate-500">
              No non-negated diseases or medications extracted yet.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.topTenData}
                  layout="vertical"
                  margin={{ top: 5, right: 20, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={140}
                    tick={{ fontSize: 12 }}
                  />
                  <Tooltip />
                  <Bar dataKey="count" name="Mentions" radius={[0, 4, 4, 0]}>
                    {metrics.topTenData.map((item, idx) => (
                      <Cell
                        key={`${item.name}-${idx}`}
                        fill={
                          item.type === "DISEASE"
                            ? ENTITY_COLORS.DISEASE.hex
                            : ENTITY_COLORS.MEDICATION.hex
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Recent Notes Table */}
      <section className="mt-6 rounded-xl border bg-white shadow-sm">
        <div className="border-b px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Notes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-6 py-3 font-medium">Note</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 font-medium">Entities</th>
                <th className="px-6 py-3 font-medium">OCR Preview</th>
                <th className="px-6 py-3 font-medium">Created</th>
                <th className="px-6 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {notes.slice(0, 20).map((note) => {
                const filename =
                  note.image_path?.split("/").pop()?.replace(/^[0-9a-f-]+-/, "") ||
                  note.id.slice(0, 8);
                const entCount = metrics.entityCountByNote.get(note.id) ?? 0;

                return (
                  <tr key={note.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3.5 font-medium text-slate-900">
                      {filename}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge status={note.status} />
                    </td>
                    <td className="px-6 py-3.5 text-slate-700">{entCount}</td>
                    <td className="max-w-xs truncate px-6 py-3.5 text-slate-600">
                      {note.ocr_text || note.error || "—"}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3.5 text-slate-500">
                      {new Date(note.created_at).toLocaleString()}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <Link
                        href={`/notes/${note.id}`}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-800"
                      >
                        View
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
