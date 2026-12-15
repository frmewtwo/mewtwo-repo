'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.__settings = { zoko: { audioMode: 'both', requestTimeoutMs: '12000' } };

function json(value, status) {
  return new Response(JSON.stringify(value), {
    status: status || 200,
    headers: { 'content-type': 'application/json' }
  });
}
function html(value, status) {
  return new Response(value, {
    status: status || 200,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  });
}

const mockMedia = (overrides) => ({
  id: 21, idMal: 21, episodes: 3, seasonYear: 1999, format: 'TV', status: 'RELEASING',
  averageScore: 86,
  title: { english: 'Mock Piece', romaji: 'Mock Piece JP', native: 'モック' },
  coverImage: { extraLarge: 'https://img.example/cover.jpg', large: 'https://img.example/cover-s.jpg' },
  genres: ['Action'], description: '<p>Mock <b>synopsis</b>.</p>',
  nextAiringEpisode: null,
  ...overrides
});
const searchPage = {
  data: { Page: { media: [mockMedia({}), mockMedia({ id: 999, idMal: null, title: { english: 'Unmapped Show', romaji: '', native: '' } })] } }
};
const detailMedia = {
  data: { Media: mockMedia({}) }
};
// Embed config obfuscated exactly as the player does: XOR then base64.
function zokoBlob(cfg) {
  const key = 'otaku-embed-v1';
  const plain = Buffer.from(JSON.stringify(cfg), 'utf8');
  const out = Buffer.alloc(plain.length);
  for (let i = 0; i < plain.length; i++) out[i] = plain[i] ^ key.charCodeAt(i % key.length);
  return out.toString('base64');
}
const zokoCfg = {
  src: 'https://hls.example/p/abc/master.m3u8?v=deadbeef',
  backup_src: 'https://hls-backup.example/p/abc/master.m3u8',
  subtitles: [
    { lang: 'en', label: 'English', default: true, src: 'https://hls.example/subs/en.vtt' },
    { lang: 'es', label: 'Español', default: false, src: 'https://hls.example/subs/es.vtt' }
  ],
  chapters: [
    { start: 0, end: 90, title: 'OP' },
    { start: 1300, end: 1420, title: 'ED' }
  ]
};
const embedHtml = '<html><body><script>window.__P = "' + zokoBlob(zokoCfg) + '";</script></body></html>';

let detailFailuresLeft = 0;
global.fetch = async (url, init) => {
  const target = String(url);
  const options = init || {};
  if (target === 'https://graphql.anilist.co' && options.method === 'POST') {
    const body = JSON.parse(options.body || '{}');
    const query = body.query || '';
    if (query.includes('Media(id:')) {
      if (detailFailuresLeft > 0) {
        detailFailuresLeft--;
        return new Response('rate limited', { status: 429, headers: { 'Retry-After': '0' } });
      }
      return json(detailMedia);
    }
    return json(searchPage);
  }
  if (target === 'https://zokoanime.video/stream/mal/21/1/sub') return html(embedHtml);
  if (target === 'https://zokoanime.video/stream/mal/21/1/dub') return html(embedHtml);
  return json({ message: 'not found' }, 404);
};

const provider = require('../providers/zoko.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
const source = manifest.sources.find((entry) => entry.id === 'zoko');

async function main() {
  assert.ok(source, 'Zoko must be registered in index.json');
  assert.deepEqual(provider.getInfo(), {
    name: source.name, lang: source.lang, baseUrl: 'https://zokoanime.video',
    logo: source.logo, type: source.type, version: source.version
  });
  assert.deepEqual(provider.getSettings().map((i) => i.key), source.settings.map((i) => i.key));

  // Titles without a MAL mapping are filtered out, not listed as dead rows.
  const found = await provider.search('Mock Piece', 1, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].title, 'Mock Piece');
  // Raw AniList statuses crash the app's search normalization; every
  // emitted status must be in its enum.
  assert.equal(found[0].status, 'ongoing');
  assert.equal(provider._statusOf('FINISHED'), 'completed');
  assert.equal(provider._statusOf('RELEASING'), 'ongoing');
  assert.equal(provider._statusOf('NOT_YET_RELEASED'), 'ongoing');
  assert.equal(provider._statusOf('CANCELLED'), 'cancelled');
  assert.equal(found[0].malId, 21);
  assert.equal(found[0].id, 'zoko://anime/21');

  const detail = await provider.getDetail('21', {});
  assert.equal(detail.malId, 21);
  assert.equal(detail.status, 'ongoing');
  assert.equal(detail.episodes.length, 6, '3 episodes x sub+dub');
  assert.deepEqual(detail.episodes.map((e) => e.category), ['sub', 'dub', 'sub', 'dub', 'sub', 'dub']);
  const ep1 = detail.episodes[0];
  assert.deepEqual(provider._parseEpisode(ep1.url), { malId: '21', number: 1, category: 'sub' });

  // Embed config round-trips through base64+XOR+UTF-8 (incl. non-ASCII labels).
  const streams = await provider.getVideoSources(ep1.url, {});
  assert.equal(streams.length, 2, 'primary + backup source');
  assert.equal(streams[0].url, zokoCfg.src);
  assert.equal(streams[0].container, 'hls');
  assert.equal(streams[0].kind, 'sub');
  assert.equal(streams[0].subtitles.length, 2);
  assert.equal(streams[0].subtitles[1].label, 'Español');
  assert.equal(streams[0].subtitles[0]['default'], true);
  assert.deepEqual(streams[0].chapters, zokoCfg.chapters);
  assert.equal(streams[1].url, zokoCfg.backup_src);

  const dub = await provider.getVideoSources(detail.episodes[1].url, {});
  assert.equal(dub[0].kind, 'dub');
  assert.equal(dub[0].audioLang, 'en');

  assert.deepEqual(await provider.getVideoSources('bogus', {}), []);

  // Regression (device log): AniList HTTP 429 made getDetail throw and the
  // detail screen failed to load. Rate limits now retry with backoff.
  detailFailuresLeft = 2;
  const retried = await provider.getDetail('999', {});
  assert.equal(retried.malId, 21, 'detail must succeed after 429 retries');
  assert.equal(detailFailuresLeft, 0);
  // Movies reporting 0 episodes still have one playable part.
  assert.equal(provider._episodeCount({ episodes: 0, format: 'MOVIE' }), 1);
  assert.equal(provider._episodeCount({ episodes: 0, format: 'TV', nextAiringEpisode: null }), 0);

  console.log('Zoko mocked AniList mapping, synthetic episodes and embed-config tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
