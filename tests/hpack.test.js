const assert = require("node:assert/strict");

// Mirror the helper Zangetsu injects into provider scripts. H-Pack delegates to
// it when present and falls back to its own implementation when it is absent.
global.htmlText = function (html) {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
};

const provider = require("../providers/hpack.js");

const HOME_HTML = [
  '<a href="https://oppai.stream/watch/overflow-episode-1">',
  '<img alt="Overflow 01 thumbnail" data-src="https://img.example/overflow.jpg">',
  "</a>",
  '<a href="https://oppai.stream/watch/gosenzo-episode-2">',
  '<img alt="Gosenzo 02 thumbnail" data-src="https://img.example/gosenzo.jpg">',
  "</a>",
].join("");

// The uncensored category page is how Oppai tags a series; H-Pack folds that
// flag into every merged listing row.
const UNCENSORED_HTML = [
  '<a href="https://oppai.stream/watch/overflow-uncensored-episode-1">',
  '<img alt="Overflow Uncensored 01 thumbnail" data-src="https://img.example/overflow.jpg">',
  "</a>",
].join("");

const DETAIL_HTML = [
  '<html><head>',
  '<meta property="og:title" content="Overflow">',
  '<meta property="og:image" content="https://img.example/overflow.jpg">',
  '<meta property="og:description" content="A story about overflowing.">',
  "</head><body>",
  '<a href="https://oppai.stream/watch/overflow-episode-1" epid="1">Ep 1</a>',
  '<a href="https://oppai.stream/watch/overflow-episode-2" epid="2">Ep 2</a>',
  '<div class="wrap-genres"><a href="/category/uncensored"><p>Uncensored</p></a></div></div>',
  "</body></html>",
].join("");

const EMPTY_API = JSON.stringify({ data: { items: [], results: {} } });
const calls = [];

global.fetch = async (url, init) => {
  const requestUrl = String(url);
  calls.push(requestUrl);
  const ok = (body) => ({
    ok: true,
    status: 200,
    url: requestUrl,
    body,
    headers: { get: () => "text/html; charset=utf-8" },
  });

  if (requestUrl === "https://oppai.stream/") return ok(HOME_HTML);
  if (requestUrl === "https://oppai.stream/category/uncensored") return ok(UNCENSORED_HTML);
  if (requestUrl.indexOf("https://oppai.stream/api/search.php") === 0) {
    // Oppai filters on the server; the provider deliberately does not re-filter.
    const query = String((init && init.body) || "");
    return ok(query.includes("overflow") ? HOME_HTML.split('<a href="https://oppai.stream/watch/gosenzo-episode-2">')[0] : "");
  }
  if (requestUrl.indexOf("https://oppai.stream/series/") === 0) return ok(DETAIL_HTML);
  if (requestUrl.indexOf("https://apiv2.hentaverse.com/api/v1/content/") === 0) return ok(EMPTY_API);

  // Every other host is deliberately unavailable: one dead site must never
  // stop H-Pack from returning what the live sites produced.
  return { ok: false, status: 503, url: requestUrl, body: "", headers: { get: () => "" } };
};

function decodeRefs(url) {
  assert.match(url, /^multi:\/\//);
  return JSON.parse(decodeURIComponent(url.slice(8)));
}

async function main() {
  const info = provider.getInfo();
  assert.equal(provider.version, "1.2.2");
  assert.equal(info.name, "H-Pack (8-in-1)");
  assert.equal(info.type, "anime");
  assert.equal(info.lang, "en");
  assert.equal(info.version, "1.2.2");
  assert.equal(info.baseUrl, "https://oppai.stream");
  assert.equal(info.logo, "https://oppai.stream/assets/logo/favicon-32x32.png");
  assert.deepEqual(provider.getSettings(), []);

  const sections = await provider.getHome({});
  assert.ok(Array.isArray(sections));
  assert.equal(sections[0].title, "Latest Releases (All 8)");
  assert.ok(sections[0].items.length >= 2);
  assert.ok(sections.some((section) => /Oppai\.stream/.test(section.title)));

  const rows = await provider.search("overflow", 1, {});
  assert.ok(rows.length >= 1);
  assert.ok(rows.every((row) => /overflow/i.test(row.title)));
  assert.match(rows[0].title, /\[Uncensored\]$/);
  const refs = decodeRefs(rows[0].url);
  assert.ok(refs.some((ref) => ref.s === "oppai"));
  assert.ok(refs.every((ref) => /^https:\/\//.test(ref.u)));

  const detail = await provider.getDetail(rows[0].url);
  assert.equal(detail.title, "Overflow [Uncensored]");
  assert.ok(Array.isArray(detail.episodes));
  assert.equal(detail.episodes.length, 2);
  assert.ok(detail.genres.includes("Uncensored"));

  const episodes = await provider.getEpisodes(rows[0].url);
  assert.equal(episodes.length, 2);
  assert.equal(episodes[0].number, 1);

  await assert.rejects(
    () => provider.getVideoSources("https://unknown.example/watch/1"),
    /unrecognized episode URL/
  );
  await assert.rejects(
    () => provider.getStreams("https://unknown.example/watch/1"),
    /unrecognized episode URL/
  );

  const badUrls = calls.filter((url) => !/^https:\/\//.test(url));
  assert.deepEqual(badUrls, [], "H-Pack attempted a non-HTTPS request");

  console.log("H-Pack mocked integration tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
