'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

global.__settings = { '2dhive': { audioMode: 'both', requestTimeoutMs: '12000' } };

function html(value, status) {
  return new Response(value, {
    status: status || 200,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  });
}
function json(value, status) {
  return new Response(JSON.stringify(value), {
    status: status || 200,
    headers: { 'content-type': 'application/json' }
  });
}

const searchJson = {
  results: [{
    id: 52588, title: 'Mock Show', englishTitle: 'Mock Show',
    imageUrl: 'https://img.example/mock.jpg', score: 8.1, type: 'TV', episodes: 12, year: 2024
  }]
};
// MegaPlay payload encrypted exactly as the player does (AES-256-CBC, public keys).
function megaEnc(payload) {
  const key = Buffer.from('i?LMTAx0Q6,:}50U'.padEnd(32, '\0'), 'utf8');
  const iv = Buffer.from("W0;27ToaUpl_P%'c".padEnd(16, '\0'), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  // MegaPlay ships base64url (with '-'/'_'), never standard base64.
  return Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]).toString('base64url');
}
const megaFile = 'https://fetch1.example/anime/abc123/master.m3u8';
const megaPayload = {
  tracks: [
    { file: 'https://subs.example/eng.vtt', label: 'English', kind: 'captions', default: true },
    { file: 'https://subs.example/chi.vtt', label: 'Chinese (Simplified)', kind: 'captions' }
  ],
  intro: { start: 0, end: 90 },
  outro: { start: 1300, end: 1420 }
};
const detailHtml = [
  '<html><head>',
  '<meta property="og:title" content="Watch Mock Show Online Free">',
  '<meta property="og:image" content="https://img.example/mock-wide.jpg">',
  '<script type="application/ld+json">{"numberOfEpisodes":4}</script>',
  '</head><body>',
  '<h1>Mock Show</h1>',
  '<a href="/genre?genre=Action">Action</a>',
  '<a href="/episode?anime=52588&amp;ep_num=1">EP 1</a>',
  '<a href="/episode?anime=52588&amp;ep_num=2">EP 2</a>',
  '</body></html>'
].join('\n');
const homeHtml = [
  '<html><body>',
  '<a href="/anime?anime=52588"><img src="https://img.example/mock.jpg" alt="Mock Show"></a>',
  '</body></html>'
].join('\n');
const embedHtml = '<html><body><div data-id="7159"></div></body></html>';

global.fetch = async (url, init) => {
  const target = String(url);
  const options = init || {};
  if (options.method === 'HEAD') return new Response(null, { status: 200 });
  if (target === 'https://2dhive.com/api/search?q=Mock%20Show') return json(searchJson);
  if (target === 'https://2dhive.com/') return html(homeHtml);
  if (target === 'https://2dhive.com/anime?anime=52588') return html(detailHtml);
  if (target === 'https://megaplay.buzz/stream/mal/52588/1/sub') return html(embedHtml);
  if (target === 'https://megaplay.buzz/stream/mal/52588/1/dub') return html(embedHtml);
  if (target.startsWith('https://megaplay.buzz/stream/getSourcesNew')) {
    assert.ok(target.includes('id=7159'), 'must request the embed data-id');
    const payload = { ...megaPayload, file: megaFile };
    return json({ enc: megaEnc(payload), tracks: megaPayload.tracks, intro: megaPayload.intro, outro: megaPayload.outro, server: 4 });
  }
  return html('not found', 404);
};

const provider = require('../providers/2dhive.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
const source = manifest.sources.find((entry) => entry.id === '2dhive');

async function main() {
  assert.ok(source, '2DHive must be registered in index.json');
  assert.deepEqual(provider.getInfo(), {
    name: source.name, lang: source.lang, baseUrl: 'https://2dhive.com',
    logo: source.logo, type: source.type, version: source.version
  });
  assert.deepEqual(provider.getSettings().map((i) => i.key), source.settings.map((i) => i.key));

  // Pure-JS AES-256-CBC must match Node crypto byte-for-byte.
  const roundTrip = provider._aesCbcDecryptStr(megaEnc({ file: megaFile }), 'i?LMTAx0Q6,:}50U', "W0;27ToaUpl_P%'c");
  assert.equal(roundTrip, JSON.stringify({ file: megaFile }));

  const found = await provider.search('Mock Show', 1, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].id, '2dhive://anime/52588');
  assert.equal(found[0].malId, 52588);
  assert.equal(found[0].cover, 'https://img.example/mock.jpg');

  const detail = await provider.getDetail('52588', {});
  assert.equal(detail.title, 'Mock Show');
  // SSR rail links only episodes 1-2, but the page reports 4 total;
  // missing numbers are synthesized (playback is MAL-addressed anyway).
  assert.deepEqual(detail.episodes.map((e) => [e.number, e.category]),
    [[1, 'sub'], [1, 'dub'], [2, 'sub'], [2, 'dub'], [3, 'sub'], [3, 'dub'], [4, 'sub'], [4, 'dub']]);
  const ep1 = detail.episodes[0];
  assert.deepEqual(provider._parseEpisode(ep1.url), { malId: '52588', number: 1, category: 'sub' });

  const streams = await provider.getVideoSources(ep1.url, {});
  assert.equal(streams.length, 1);
  assert.equal(streams[0].url, megaFile);
  assert.equal(streams[0].container, 'hls');
  assert.equal(streams[0].kind, 'sub');
  assert.equal(streams[0].subtitles.length, 2);
  assert.equal(streams[0].subtitles[0]['default'], true);
  assert.deepEqual(streams[0].intro, { start: 0, end: 90 });
  assert.deepEqual(streams[0].outro, { start: 1300, end: 1420 });

  const dub = await provider.getVideoSources(detail.episodes[1].url, {});
  assert.equal(dub[0].kind, 'dub');

  assert.deepEqual(await provider.getVideoSources('bogus', {}), []);
  console.log('2DHive mocked search, detail, AES and MegaPlay tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
