'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.__settings = { kickassanime: { audioMode: 'both', requestTimeoutMs: '12000' } };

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

const poster = { formats: ['jpeg', 'webp'], sm: 'mock-sm', hq: 'mock-hq', aspectRatio: 0.66 };
const searchJson = [{
  slug: 'mock-show-1234', title: 'Mock Show JP', title_en: 'Mock Show', type: 'tv',
  year: 2024, poster, rating: 'PG-13', status: 'finished_airing'
}];
const showJson = {
  slug: 'mock-show-1234', title: 'Mock Show JP', title_en: 'Mock Show',
  synopsis: 'A mock synopsis.', genres: ['Action'], year: 2024, status: 'finished_airing',
  poster, banner: { formats: ['jpeg'], sm: 'mock-b-sm', hq: 'mock-b-hq' },
  locales: ['ja-JP', 'en-US'], rating: 'PG-13', type: 'tv'
};
const thumb = (n) => ({ formats: ['jpeg'], sm: 't' + n + '-sm', hq: 't' + n + '-hq', aspectRatio: 1.77 });
const ep = (n, slug) => ({ slug, episode_number: n, episode_string: String(n), thumbnail: thumb(n) });
const jaPage1 = {
  current_page: 1,
  pages: [{ number: 1, from: '01', to: '02', eps: [1, 2] }, { number: 2, from: '03', to: '03', eps: [3] }],
  result: [ep(1, 'aaaa11'), ep(2, 'bbbb22')]
};
const jaPage2 = { current_page: 2, pages: jaPage1.pages, result: [ep(3, 'cccc33')] };
const enPage1 = {
  current_page: 1, pages: [{ number: 1, from: '01', to: '01', eps: [1] }],
  result: [ep(1, 'dddd44')]
};
const episodeJson = {
  slug: 'aaaa11', show_slug: 'mock-show-1234', episode_number: 1, language: 'ja-JP',
  servers: [
    { name: 'VidStreaming', shortName: 'Vid', src: 'https://krussdomi.com/cat-player/player?id=abc123&source=vidstream&ln=ja-JP' },
    { name: 'VidStreaming Mirror', shortName: 'Vid', src: 'https://krussdomi.com/cat-player/player?id=abc123&source=vidstream&ln=ja-JP' }
  ]
};
// Island props in the escaped form the embed page ships.
const embedHtml = [
  '<html><body>',
  '<astro-island props="{&quot;manifest&quot;:[0,&quot;https://hls.krussdomi.example/manifest/abc123/master.m3u8&quot;],&quot;subtitles&quot;:[1,[[0,{&quot;language&quot;:[0,&quot;eng&quot;],&quot;name&quot;:[0,&quot;English&quot;],&quot;src&quot;:[0,&quot;https://subst.example/abc123/en.vtt&quot;]}]]]}"></astro-island>',
  '</body></html>'
].join('\n');

const requests = [];
global.fetch = async (url, init) => {
  const target = String(url);
  const options = init || {};
  requests.push({ url: target, options });
  if (target === 'https://kaa.lt/api/search') return json(searchJson);
  if (target === 'https://kaa.lt/api/show/mock-show-1234') return json(showJson);
  if (target === 'https://kaa.lt/api/show/mock-show-1234/language') return json({ result: ['ja-JP', 'en-US'] });
  if (target.startsWith('https://kaa.lt/api/show/mock-show-1234/episodes')) {
    if (target.includes('lang=en-US')) return json(enPage1);
    if (target.includes('page=2')) return json(jaPage2);
    return json(jaPage1);
  }
  if (target === 'https://kaa.lt/api/show/mock-show-1234/episode/ep-1-aaaa11') return json(episodeJson);
  if (target.startsWith('https://krussdomi.com/cat-player/player')) return html(embedHtml);
  if (target === 'https://kaa.lt/api/show/recent') return json({ result: searchJson });
  if (target === 'https://kaa.lt/api/home_data') return json({ recent_update: [...searchJson.map((s) => ({ ...s, watch_uri: '/' + s.slug + '/ep-1-aaaa11', episode_string: '1' }))] });
  return json({ message: 'Route not found' }, 404);
};

const provider = require('../providers/kickassanime.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
const source = manifest.sources.find((entry) => entry.id === 'kickassanime');

async function main() {
  assert.ok(source, 'KickAssAnime must be registered in index.json');
  assert.deepEqual(provider.getInfo(), {
    name: source.name, lang: source.lang, baseUrl: 'https://kaa.lt',
    logo: source.logo, type: source.type, version: source.version
  });
  assert.deepEqual(provider.getSettings().map((i) => i.key), source.settings.map((i) => i.key));

  const found = await provider.search('Mock Show', 1, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 'mock-show-1234');
  // Raw upstream statuses crash the app's search normalization; every
  // emitted status must be in its enum.
  assert.equal(found[0].status, 'completed');
  assert.equal(provider._statusOf('currently_airing'), 'ongoing');
  assert.equal(provider._statusOf('finished_airing'), 'completed');
  assert.equal(provider._statusOf('something-else'), 'unknown');
  assert.equal(found[0].cover, 'https://kaa.lt/image/poster/mock-hq.jpg');
  const searchReq = requests.find((r) => r.url === 'https://kaa.lt/api/search');
  assert.equal(searchReq.options.method, 'POST');
  assert.deepEqual(JSON.parse(searchReq.options.body), { query: 'Mock Show' });

  const detail = await provider.getDetail('mock-show-1234', {});
  assert.equal(detail.title, 'Mock Show');
  assert.equal(detail.status, 'completed');
  // 3 sub episodes across 2 pages + 1 dub episode, sub before dub per number.
  assert.deepEqual(detail.episodes.map((e) => [e.number, e.category]),
    [[1, 'sub'], [1, 'dub'], [2, 'sub'], [3, 'sub']]);
  const ep1 = detail.episodes[0];
  assert.deepEqual(provider._parseEpisode(ep1.url),
    { slug: 'mock-show-1234', epSlug: 'ep-1-aaaa11', locale: 'ja-JP' });

  const streams = await provider.getVideoSources(ep1.url, {});
  assert.equal(streams.length, 1, 'identical server mirrors must dedupe');
  assert.equal(streams[0].url, 'https://hls.krussdomi.example/manifest/abc123/master.m3u8');
  assert.equal(streams[0].container, 'hls');
  assert.equal(streams[0].kind, 'sub');
  assert.equal(streams[0].headers.Referer, 'https://krussdomi.com/');
  assert.equal(streams[0].headers.Origin, 'https://krussdomi.com');
  assert.equal(streams[0].subtitles.length, 1);
  assert.equal(streams[0].subtitles[0].lang, 'eng');
  assert.equal(streams[0].subtitles[0].label, 'English');

  // Dub-only mode keeps only the en-US episode row.
  global.__settings.kickassanime.audioMode = 'dub';
  const dubDetail = await provider.getDetail('mock-show-1234', {});
  assert.deepEqual(dubDetail.episodes.map((e) => e.category), ['dub']);
  global.__settings.kickassanime.audioMode = 'both';

  assert.deepEqual(await provider.getVideoSources('bogus', {}), []);
  console.log('KickAssAnime mocked API, paging, embed and header tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
