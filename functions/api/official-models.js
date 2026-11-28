const DOCS = "https://developers.openai.com/api/docs/";
const CACHE_SECONDS = 300;
const MODELS_PER_PAGE = 24;
const ENDPOINTS = {
  chat: "v1/chat/completions",
  transcribe: "v1/audio/transcriptions",
  tts: "v1/audio/speech",
};

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const page = Number(url.searchParams.get("page") ?? "0");
  if (!Number.isInteger(page) || page < 0) {
    return Response.json({ error: "Invalid page" }, { status: 400 });
  }
  url.search = new URLSearchParams({ page: String(page) }).toString();
  const cacheKey = new Request(url);
  const cached = await caches.default.match(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const [index, deprecationTable] = await Promise.all([
      readDocumentation("models/all.md"),
      readDocumentation("deprecations.md"),
    ]);
    const paths = modelPaths(index);
    if (!paths.length) {
      throw new Error("No model pages in the OpenAI catalog");
    }
    const pages = Math.ceil(paths.length / MODELS_PER_PAGE);
    if (page >= pages) {
      return Response.json({ error: "Invalid page" }, { status: 400 });
    }
    const shutdowns = shutdownDates(deprecationTable);
    const start = page * MODELS_PER_PAGE;
    const models = paths.slice(start, start + MODELS_PER_PAGE);
    const results = [];
    for (let i = 0; i < models.length; i += 6) {
      const batch = await Promise.allSettled(models.slice(i, i + 6).map(async (path) => {
        return modelsFromDocument(await readDocumentation(path), shutdowns);
      }));
      results.push(...batch);
    }
    const complete = results.every((entry) => entry.status === "fulfilled");
    const entries = results.flatMap((entry) => entry.status === "fulfilled" ? entry.value : []);
    const response = Response.json({ page, pages, complete, entries, checkedAt: Date.now() }, {
      headers: { "Cache-Control": complete ? `public, max-age=${CACHE_SECONDS}` : "no-store" },
    });
    if (complete) {
      context.waitUntil(caches.default.put(cacheKey, response.clone()).catch(() => {}));
    }
    return response;
  } catch (error) {
    return Response.json(
      { error: "OpenAI model catalog unavailable", detail: error.message },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

async function readDocumentation(path) {
  let response;
  try {
    response = await fetch(new URL(path, DOCS), {
      headers: { Accept: "text/markdown" },
      signal: AbortSignal.timeout(5_000),
      cf: { cacheEverything: true, cacheTtl: CACHE_SECONDS },
    });
  } catch (error) {
    throw new Error(`OpenAI ${path}: ${error.name}`);
  }
  if (!response.ok || !response.headers.get("Content-Type")?.includes("text/markdown")) {
    throw new Error(`OpenAI ${path}: HTTP ${response.status} (${response.headers.get("Content-Type") || "no content type"})`);
  }
  return response.text();
}

function modelPaths(index) {
  const paths = new Set();
  for (const match of index.matchAll(/^-\s+\[[^\]\r\n]+\]\(\/api\/docs\/(models\/[a-z0-9.-]+\.md)\):([^\r\n]*)/gim)) {
    if (!/^\s*Shut down\b/i.test(match[2])) {
      paths.add(match[1]);
    }
  }
  return [...paths];
}

function shutdownDates(markdown) {
  const dates = new Map();
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) {
      continue;
    }
    const [, dateColumn, modelColumn] = line.split("|");
    const date = dateColumn?.replaceAll("*", "").trim();
    if (!modelColumn || !/^(?:[A-Z][a-z]{2} \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})$/.test(date)) {
      continue;
    }
    const time = Date.parse(`${date} UTC`);
    if (!Number.isFinite(time)) {
      continue;
    }
    for (const match of modelColumn.matchAll(/`([a-z0-9][a-z0-9._:-]*)`/gi)) {
      const id = match[1];
      dates.set(id, Math.min(dates.get(id) ?? Infinity, time));
    }
  }
  return dates;
}

function modelsFromDocument(markdown, shutdowns) {
  const status = markdown.match(/^Status:\s*([^\r\n]+)$/im)?.[1] || "";
  if (/shut down/i.test(status)) {
    return [];
  }
  const supported = new Set();
  for (const match of markdown.matchAll(/^\|\s*[^|\n]+\|\s*`(v1\/[^`\n]+)`\s*\|\s*Supported\s*\|/gm)) {
    supported.add(match[1]);
  }
  const kinds = Object.keys(ENDPOINTS).filter((kind) => supported.has(ENDPOINTS[kind]));
  if (supported.has("v1/realtime")) {
    const input = markdown.match(/^- Input modalities:[ \t]*([^\r\n]+)/im)?.[1] || "";
    const output = markdown.match(/^- Output modalities:[ \t]*([^\r\n]+)/im)?.[1] || "";
    if (/\btext\b/i.test(input) && /\baudio\b/i.test(output)) {
      kinds.push("realtimeSpeech");
    }
  }
  if (!kinds.length) {
    return [];
  }
  const id = markdown.match(/^Model ID:\s*`([a-z0-9][a-z0-9._:-]*)`/im)?.[1];
  if (!id) {
    throw new Error("Model ID missing from OpenAI documentation");
  }
  const defaultSnapshot = markdown.match(/^-\s*Default snapshot:\s*`([^`]+)`/im)?.[1];
  const snapshots = markdown.split(/^## Snapshots\s*$/im)[1]?.split(/^## /m)[0] || "";
  const entries = new Map([[id, status]]);
  for (const match of snapshots.matchAll(/^-\s*`([a-z0-9][a-z0-9._:-]*)`([^\r\n]*)/gim)) {
    if (match[1] !== id) {
      entries.set(match[1], match[2]);
    }
  }
  for (const [model, lifecycle] of entries) {
    const shutdown = shutdowns.get(model) ?? (model === id ? shutdowns.get(defaultSnapshot) : undefined);
    if (/shut down/i.test(lifecycle) || (shutdown !== undefined && shutdown <= Date.now())) {
      entries.delete(model);
      continue;
    }
    entries.set(model, {
      id: model,
      kinds,
      deprecated: /deprecated/i.test(lifecycle) || shutdown !== undefined,
      shutdown: shutdown === undefined ? null : new Date(shutdown).toISOString().slice(0, 10),
    });
  }
  return [...entries.values()];
}
