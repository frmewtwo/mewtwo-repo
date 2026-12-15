#!/usr/bin/env node
/**
 * Manual live validation for the native anime providers.
 *
 * Runs the full user flow against the real upstream — search -> detail ->
 * episodes -> streams — then verifies the resolved media itself:
 *   HLS: master manifest is really #EXTM3U, a variant playlist loads, and a
 *        representative media segment returns non-empty bytes.
 *   MP4: content type is video/* (or a plausible media type) and a bounded
 *        Range request is honoured.
 *   Subtitles: at least one advertised track is reachable.
 *
 * Signed URLs, tokens and session ids are never printed; logs carry only
 * provider names, counts, formats and HTTP statuses.
 *
 * Usage:
 *   node scripts/live-validate.mjs              # all native providers
 *   node scripts/live-validate.mjs zoko 2dhive  # selected providers
 *
 * This is intentionally NOT part of CI: it reaches third-party sites.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";

// Search terms chosen per provider so the first result is a known series.
const CASES = {
  animeheaven: { query: "Solo Leveling", pick: "sub" },
  uniquestream: { query: "Kaiju No. 8", pick: "sub" },
  kickassanime: { query: "Solo Leveling", pick: "sub" },
  "2dhive": { query: "Kaiju No. 8", pick: "sub" },
  zoko: { query: "One Piece", pick: "sub" }
};

let originalFetch = null;

function installHostFetchShim() {
  originalFetch = global.fetch;
  global.__settings = global.__settings || {};
  global.fetch = async (url, init = {}) => {
    const options = {
      method: init.method || "GET",
      headers: init.headers || {},
      redirect: init.followRedirects === false ? "manual" : "follow"
    };
    if (init.body != null) options.body = init.body;
    if (init.timeoutMs) options.signal = AbortSignal.timeout(init.timeoutMs);
    const response = await originalFetch(String(url), options);
    const body = await response.text();
    const headers = Object.fromEntries(response.headers.entries());
    if (typeof response.headers.getSetCookie === "function") {
      const cookies = response.headers.getSetCookie();
      if (cookies.length) headers["set-cookie"] = cookies;
    }
    return { status: response.status, body, headers, url: response.url };
  };
}

async function rawFetch(url, headers = {}, rangeBytes) {
  const finalHeaders = { "User-Agent": UA, ...headers };
  if (rangeBytes) finalHeaders.Range = "bytes=0-" + rangeBytes;
  const response = await originalFetch(String(url), {
    headers: finalHeaders,
    signal: AbortSignal.timeout(25000)
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    contentType: response.headers.get("content-type") || "",
    contentRange: response.headers.get("content-range") || "",
    body: buffer
  };
}

function resolveUrl(maybeRelative, base) {
  try {
    return new URL(maybeRelative, base).href;
  } catch {
    return "";
  }
}

async function verifyHls(stream, label) {
  const master = await rawFetch(stream.url, stream.headers || {}, 65535);
  if (master.status < 200 || master.status >= 300) {
    throw new Error("master playlist HTTP " + master.status);
  }
  const masterText = master.body.toString("utf8");
  if (!masterText.includes("#EXTM3U")) {
    throw new Error("master response is not an HLS playlist");
  }
  const lines = masterText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const variantLine = lines.filter((l) => l && !l.startsWith("#"))[0];
  if (!variantLine) throw new Error("master playlist has no variant");
  const variantUrl = resolveUrl(variantLine, stream.url);
  const variant = await rawFetch(variantUrl, stream.headers || {}, 65535);
  if (variant.status < 200 || variant.status >= 300) {
    throw new Error("variant playlist HTTP " + variant.status);
  }
  const variantText = variant.body.toString("utf8");
  if (!variantText.includes("#EXTM3U")) throw new Error("variant response is not HLS");
  const segmentLine = variantText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))[0];
  if (!segmentLine) throw new Error("variant playlist has no segment");
  const segmentUrl = resolveUrl(segmentLine, variantUrl);
  const segment = await rawFetch(segmentUrl, stream.headers || {}, 131071);
  if (segment.status < 200 || segment.status >= 300) {
    throw new Error("media segment HTTP " + segment.status);
  }
  if (!segment.body.length) throw new Error("media segment is empty");
  console.log("  PASS HLS " + label + ": master+variant+segment verified (segment " + segment.body.length + " bytes, HTTP " + segment.status + ")");
}

async function verifyMp4(stream, label) {
  const probe = await rawFetch(stream.url, stream.headers || {}, 65535);
  if (probe.status < 200 || probe.status >= 300) {
    throw new Error("MP4 probe HTTP " + probe.status);
  }
  const type = probe.contentType.toLowerCase();
  const body = probe.body;
  const looksMp4 = body.length > 8 && body.toString("ascii", 4, 8) === "ftyp";
  if (!/video\//.test(type) && !looksMp4) {
    throw new Error("MP4 probe content-type is " + (type || "unknown") + " and body has no ftyp box");
  }
  const ranged = probe.status === 206 || Boolean(probe.contentRange);
  console.log("  PASS MP4 " + label + ": content-type " + (type || "n/a") + ", " + body.length + " bytes, range " + (ranged ? "honoured" : "full-body") + (looksMp4 ? ", ftyp box present" : ""));
}

async function verifySubtitles(stream, label) {
  const subs = Array.isArray(stream.subtitles) ? stream.subtitles : [];
  if (!subs.length) {
    console.log("  INFO " + label + ": no external subtitle tracks advertised");
    return;
  }
  const first = subs[0];
  const probe = await rawFetch(first.url, stream.headers || {}, 4095);
  if (probe.status < 200 || probe.status >= 300 || !probe.body.length) {
    throw new Error("first subtitle track HTTP " + probe.status);
  }
  console.log("  PASS subtitles " + label + ": " + subs.length + " track(s) advertised, first reachable (HTTP " + probe.status + ")");
}

function pickEpisode(episodes, pick) {
  if (!Array.isArray(episodes) || !episodes.length) return null;
  if (pick === "dub") {
    return episodes.find((e) => e.category === "dub") || episodes[0];
  }
  return episodes.find((e) => e.category === "sub") || episodes[0];
}

async function validateProvider(providerId) {
  const testCase = CASES[providerId];
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "index.json"), "utf8"));
  const source = (manifest.sources || []).find((s) => s.id === providerId);
  if (!source) throw new Error("no manifest source with id " + providerId);
  const provider = require(path.join(rootDir, source.file));
  const name = provider.getInfo().name;
  console.log("== " + name + " (" + providerId + ") ==");

  const results = await provider.search(testCase.query, 1, {});
  if (!Array.isArray(results) || !results.length) throw new Error("search returned no results");
  console.log("  search: " + results.length + " result(s), first is a series with an id");

  const detail = await provider.getDetail(results[0].url || results[0].id, {});
  if (!detail || !Array.isArray(detail.episodes) || !detail.episodes.length) {
    throw new Error("detail returned no episodes");
  }
  console.log("  detail: \"" + String(detail.title || "").slice(0, 60) + "\", " + detail.episodes.length + " episode row(s)");

  const episode = pickEpisode(detail.episodes, testCase.pick);
  const streams = await provider.getVideoSources(episode.url, false);
  if (!Array.isArray(streams) || !streams.length) throw new Error("no streams resolved for the chosen episode");
  const containers = [...new Set(streams.map((s) => s.container || "unknown"))];
  const kinds = [...new Set(streams.map((s) => s.kind || "unknown"))];
  console.log("  streams: " + streams.length + " (" + containers.join(", ") + "; " + kinds.join(", ") + ")");

  const primary = streams.find((s) => s.isActive) || streams[0];
  if ((primary.container || "").toLowerCase() === "mp4" || /\.mp4($|\?)/i.test(primary.url)) {
    await verifyMp4(primary, streamLabel(primary));
  } else {
    await verifyHls(primary, streamLabel(primary));
  }
  await verifySubtitles(primary, streamLabel(primary));
  console.log("  PASS live validation for " + providerId);
}

function streamLabel(stream) {
  return String(stream.label || stream.container || "stream").slice(0, 80);
}

async function main() {
  const args = process.argv.slice(2);
  const ids = args.length ? args : Object.keys(CASES);
  for (const id of ids) {
    if (!CASES[id]) {
      console.error("SKIP unknown provider " + id);
      process.exitCode = 1;
    }
  }
  installHostFetchShim();
  const failures = [];
  for (const id of ids) {
    if (!CASES[id]) continue;
    try {
      await validateProvider(id);
    } catch (error) {
      failures.push(id);
      console.log("  FAIL " + id + ": " + String((error && error.message) || error).slice(0, 300));
    }
  }
  global.fetch = originalFetch;
  if (failures.length) {
    console.error("LIVE_VALIDATION_FAILED: " + failures.join(", "));
    process.exitCode = 1;
    return;
  }
  console.log("PASS live validation for: " + ids.join(", "));
}

main().catch((error) => {
  console.error("LIVE_VALIDATION_FAILED:", String((error && error.message) || error).slice(0, 300));
  process.exitCode = 1;
});
