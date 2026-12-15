// supabase/functions/chatbot-manual/index.ts
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-bot-key",
};

interface RawNote {
  text?: string;
}

interface RawMedia {
  type?: string;
  url?: string;
  src?: string;
  note?: string;
  notes?: RawNote[];
}

interface RawAvance {
  id?: string;
  title?: string;
  description?: string;
  progress?: number;
  media?: RawMedia[];
  subfunctions?: RawAvance[];
}

interface CleanMedia {
  type: "image" | "video";
  url: string;
  notes: string[];
}

interface ManualEntry {
  id: string;
  module: string;
  level: "function" | "subfunction";
  title: string;
  description: string;
  progress: number;
  media: CleanMedia[];
  subfunctions: ManualEntry[];
}

function extractNotes(m: RawMedia): string[] {
  const notes: string[] = [];
  if (Array.isArray(m.notes)) {
    for (const n of m.notes) {
      const text = (n?.text ?? "").trim();
      if (text) notes.push(text);
    }
  }
  if (notes.length === 0 && m.note && String(m.note).trim()) {
    notes.push(String(m.note).trim());
  }
  return notes;
}

function cleanMedia(media: unknown): CleanMedia[] {
  if (!Array.isArray(media)) return [];
  return media
    .map((raw): CleanMedia | null => {
      if (!raw || typeof raw !== "object") return null;
      const m = raw as RawMedia;
      const url = (m.url || m.src || "").trim();
      if (!url) return null;
      return {
        type: m.type === "video" ? "video" : "image",
        url,
        notes: extractNotes(m),
      };
    })
    .filter((item): item is CleanMedia => item !== null);
}

function computeProgress(item: {
  progress?: number;
  subfunctions?: ManualEntry[];
}): number {
  if (Array.isArray(item.subfunctions) && item.subfunctions.length > 0) {
    const sum = item.subfunctions.reduce(
      (acc, sub) => acc + computeProgress(sub),
      0
    );
    return Math.round(sum / item.subfunctions.length);
  }
  return Math.max(0, Math.min(100, Number(item.progress) || 0));
}

function buildEntry(
  raw: RawAvance,
  moduleName: string,
  level: "function" | "subfunction"
): ManualEntry {
  const title = (raw.title || "").trim();
  const effectiveModule = level === "function" ? title : moduleName;
  const subs = Array.isArray(raw.subfunctions)
    ? raw.subfunctions.map((sub) =>
        buildEntry(sub, effectiveModule, "subfunction")
      )
    : [];

  const entry: ManualEntry = {
    id: raw.id || "",
    module: effectiveModule,
    level,
    title,
    description: (raw.description || "").trim(),
    progress: 0,
    media: cleanMedia(raw.media),
    subfunctions: subs,
  };

  entry.progress = computeProgress(entry);
  return entry;
}

function matchesQuery(entry: ManualEntry, q: string): boolean {
  const haystack = [
    entry.module,
    entry.title,
    entry.description,
    ...entry.media.flatMap((m) => [m.url, ...m.notes]),
  ]
    .join(" ")
    .toLowerCase();

  if (haystack.includes(q)) return true;
  return entry.subfunctions.some((sub) => matchesQuery(sub, q));
}

function filterTree(entries: ManualEntry[], q: string): ManualEntry[] {
  if (!q) return entries;
  return entries
    .filter((entry) => matchesQuery(entry, q))
    .map((entry) => ({
      ...entry,
      subfunctions: filterTree(entry.subfunctions, q),
    }));
}

function toMarkdown(entries: ManualEntry[], depth = 0): string[] {
  const lines: string[] = [];
  const heading = "#".repeat(Math.min(6, depth + 2));

  for (const item of entries) {
    lines.push(`${heading} ${item.title || "Sin título"} (${item.progress}%)`);
    if (item.description) lines.push(item.description);
    for (const m of item.media) {
      lines.push(`- ${m.type === "video" ? "Video" : "Imagen"}: ${m.url}`);
      if (m.notes.length > 0) {
        lines.push(`  - Notas: ${m.notes.join(" | ")}`);
      }
    }
    if (item.subfunctions.length > 0) {
      lines.push(...toMarkdown(item.subfunctions, depth + 1));
    }
    lines.push("");
  }

  return lines;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const requiredKey = Deno.env.get("CHATBOT_MANUAL_API_KEY");
    if (requiredKey) {
      const providedKey = req.headers.get("x-bot-key");
      if (providedKey !== requiredKey) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { data, error } = await supabase
      .from("avances")
      .select("id, title, description, progress, media, subfunctions, sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) throw error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const format = (url.searchParams.get("format") || "").trim().toLowerCase();

    const tree = (data || []).map((row) =>
      buildEntry(row as RawAvance, "", "function")
    );
    const filtered = filterTree(tree, q);

    if (format === "markdown" || format === "md") {
      const md = ["# Manual del Sistema", "", ...toMarkdown(filtered)]
        .join("\n")
        .trim();
      return new Response(md, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/markdown; charset=utf-8",
        },
      });
    }

    return new Response(
      JSON.stringify({
        generated_at: new Date().toISOString(),
        query: q || null,
        total_functions: filtered.length,
        functions: filtered,
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
        },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
