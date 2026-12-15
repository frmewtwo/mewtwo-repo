'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.__settings = { uniquestream: { audioMode: 'both', requestTimeoutMs: '12000' } };

function json(value, status) {
  return new Response(JSON.stringify(value), {
    status: status || 200,
    headers: { 'content-type': 'application/json' }
  });
}

const poster = (name) => 'https://media.example/' + name + '.webp';
const searchJson = {
  series: [{
    content_id: 'SERIES1', title: 'Mock Show', image: poster('mock'), type: 'show',
    subbed: true, dubbed: true
  }],
  movies: [], episodes: []
};
const seriesJson = {
  content_id: 'SERIES1', title: 'Mock Show', description: 'Mock description.',
  images: [{ url: poster('mock-tall'), type: 'poster_tall' }],
  seasons: [
    { content_id: 'SEASON1', title: 'Season 1', season_number: 1, episode_count: 2 },
    { content_id: 'SEASON2', title: 'Season 2', season_number: 2, episode_count: 1 }
  ],
  audio_locales: ['ja-JP', 'en-US'], subtitle_locales: ['en-US'],
  genre: [{ title: 'Action', name: 'action' }], rating_avg: 4.5, rating_count: 12
};
const season1Json = [
  { content_id: 'EP1', title: 'First', episode_number: 1, image: poster('ep1'), audio_locales: ['ja-JP', 'en-US'] },
  { content_id: 'EP2', title: 'Second', episode_number: 2, image: poster('ep2'), audio_locales: ['ja-JP', 'en-US'] }
];
const season2Json = [
  { content_id: 'EP3', title: 'Third', episode_number: 1, image: poster('ep3'), audio_locales: ['ja-JP'] }
];
const subs = [
  { language: 'en-US', url: 'https://media.example/subs/en-US.vtt', mimeType: 'text/vtt' },
  { language: 'es-ES', url: 'https://media.example/subs/es-ES.vtt', mimeType: 'text/vtt' }
];
const mediaJson = {
  title: 'First', content_id: 'EP1', media_id: 'media1', dash: null,
  hls: {
    locale: 'ja-JP', playlist: 'https://cdn.example/ja/master.m3u8?sign=AAA&expires=9999999999',
    subtitles: subs, hard_subs: null, content_id: null, original: true
  },
  versions: {
    hls: [
      {
        locale: 'ja-JP', playlist: 'https://cdn.example/ja/master.m3u8?sign=AAA&expires=9999999999',
        subtitles: subs, hard_subs: null, content_id: null, original: true
      },
      {
        locale: 'en-US', playlist: 'https://cdn.example/en/master.m3u8?sign=BBB&expires=9999999999',
        subtitles: subs, hard_subs: null, content_id: null, original: false
      },
      {
        locale: 'hi-IN', playlist: 'https://cdn.example/hi/master.m3u8?sign=CCC&expires=9999999999',
        subtitles: subs, hard_subs: null, content_id: null, original: false
      }
    ]
  },
  has_local: false, coming_soon: false, locale_ready: true
};

let mediaCalls = 0;
const seriesCalls = {};
global.fetch = async (url) => {
  const target = String(url);
  if (target.includes('/api/v1/search?')) return json(searchJson);
  if (target.includes('/api/v1/videos/popular')) return json(searchJson.series);
  if (target.includes('/api/v1/videos/trending')) return json({ data: searchJson.series });
  if (target.includes('/api/v1/series/dv_4047')) {
    seriesCalls.dv = (seriesCalls.dv || 0) + 1;
    return json({ ...seriesJson, content_id: 'dv_4047' });
  }
  if (target.includes('/api/v1/series/SERIES1')) return json(seriesJson);
  if (target.includes('/api/v1/season/SEASON1/episodes')) return json(season1Json);
  if (target.includes('/api/v1/season/SEASON2/episodes')) return json(season2Json);
  if (target.includes('/api/v1/episode/EP1/media/hls/ja-JP')) { mediaCalls++; return json(mediaJson); }
  return json({ detail: 'Not Found' }, 404);
};

const provider = require('../providers/uniquestream.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
const source = manifest.sources.find((entry) => entry.id === 'uniquestream');

async function main() {
  assert.ok(source, 'UniqueStream must be registered in index.json');
  assert.deepEqual(provider.getInfo(), {
    name: source.name, lang: source.lang, baseUrl: 'https://anime.uniquestream.net',
    logo: source.logo, type: source.type, version: source.version
  });
  assert.deepEqual(provider.getSettings().map((i) => i.key), source.settings.map((i) => i.key));

  const found = await provider.search('Mock Show', 1, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 'SERIES1');
  assert.equal(found[0].cover, poster('mock'));

  const home = await provider.getHome({});
  assert.deepEqual(home.map((r) => r.title), ['Trending', 'Popular']);

  const detail = await provider.getDetail('SERIES1', {});
  assert.equal(detail.title, 'Mock Show');
  assert.deepEqual(detail.genres, ['Action']);
  assert.equal(detail.episodes.length, 3, 'episodes merge across seasons');
  // Season 2 here is a single-episode special whose API number restarts at
  // 1. It is moved after the main run and renumbered so numbers are unique
  // and monotone — the app picks episodes positionally, and a colliding
  // special at position 1 was fetched instead of the real episode 1.
  assert.deepEqual(detail.episodes.map((e) => e.number), [1, 2, 3]);
  assert.deepEqual(detail.episodes.map((e) => e.apiNumber), [1, 2, 1]);
  const ep1 = detail.episodes[0];
  assert.deepEqual(provider._parseEpisode(ep1.url),
    { seriesId: 'SERIES1', seasonId: 'SEASON1', episodeId: 'EP1' });

  // One media call yields one stream per audio locale, deduped by locale.
  const streams = await provider.getVideoSources(ep1.url, {});
  assert.equal(streams.length, 3);
  assert.deepEqual(streams.map((s) => s.audioLang), ['ja', 'en', 'hi']);
  assert.deepEqual(streams.map((s) => s.kind), ['sub', 'dub', 'dub']);
  assert.equal(streams[0].container, 'hls');
  assert.equal(streams[0].subtitles.length, 2);
  assert.equal(streams[0].subtitles[0].lang, 'en-US');
  assert.equal(streams[0].subtitles[0].format, 'vtt');
  assert.match(streams[0].headers.Referer, /uniquestream\.net/);

  // Signed playlists must be resolved fresh: a second call refetches media.
  await provider.getVideoSources(ep1.url, {});
  assert.ok(mediaCalls >= 2, 'media endpoint must be re-resolved per call, never cached');

  // Dub-only mode drops the Japanese original version.
  global.__settings.uniquestream.audioMode = 'dub';
  const dubs = await provider.getVideoSources(ep1.url, {});
  assert.deepEqual(dubs.map((s) => s.audioLang), ['en', 'hi']);
  global.__settings.uniquestream.audioMode = 'both';

  assert.deepEqual(await provider.getVideoSources('bogus', {}), []);

  // Regression (device log): trending ids like dv_4047 were rejected as
  // "missing series id", and concurrent detail/episodes/playback calls
  // tripled the season fan-out (802 requests, JS queue jammed for 12s+).
  assert.equal(provider._seriesId('dv_4047'), 'dv_4047');
  const concurrent = await Promise.all([
    provider.getDetail('dv_4047', {}),
    provider.getDetail('dv_4047', {}),
    provider.getEpisodes('dv_4047', {})
  ]);
  assert.equal(concurrent[0].episodes.length, 3);
  assert.equal(concurrent[2].length, 3);
  assert.equal(seriesCalls.dv, 1, 'concurrent detail calls must share one series fetch');

  console.log('UniqueStream mocked API, locale-version and freshness tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
