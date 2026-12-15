'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.__settings = { animeheaven: { requestTimeoutMs: '12000' } };

function html(value, status) {
  return new Response(value, {
    status: status || 200,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  });
}

const searchHtml = [
  '<html><body>',
  "<div class='similarimg'><div class='p1'><a href='anime.php?hnqk1'><img class='coverimg' src='image.php?xwhio' alt='Solo Leveling' loading='lazy'></a><div class='similarname c'><a href='anime.php?hnqk1' class='c'>Solo Leveling</a></div></div></div>",
  '</body></html>'
].join('\n');

const homeHtml = [
  '<html><body>',
  "<div class='chartimg'><a href='anime.php?nj39s'><img class='coverimg' src='image.php?nb877' alt='Mock Show' loading='lazy'><div class='chartepm bc2 c1'>11</div></a></div>",
  "<div class='charttitle c'><a href='anime.php?nj39s' class='c'>Mock Show</a></div>",
  '</body></html>'
].join('\n');

const detailHtml = [
  '<html><body>',
  "<div class='infotitle c'>Mock Show</div>",
  "<img class='posterimg' src='https://animeheaven.me/image.php?abc12' alt='Mock Show'>",
  "<div class='infodes c'>A mock description.</div>",
  "<div class='infotags c'>Tags: <a href='tags.php?tag=Action'><div class='boxitem bc2 c1'>Action</div></a></div>",
  "<div class='infoyear c'>Episodes: <div class='inline c2'>2</div> Year: <div class='inline c2'>2025</div></div>",
  '<a class=\'c\' id ="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" href= \'gate.php\'><div class=\'trackep0 watch bc2\'><div class=\'trackep watchb bc\'><div class=\'watch1 bc c\'>Episode</div><div  class= \' watch2 bc \'  >1</div></div></div></a>',
  '<a class=\'c\' id ="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" href= \'gate.php\'><div class=\'trackep0 watch bc2\'><div class=\'trackep watchb bc\'><div class=\'watch1 bc c\'>Episode</div><div  class= \' watch2 bc \'  >2</div></div></div></a>',
  '</body></html>'
].join('\n');

// The real gate page ships COMMENTED-OUT sources first: a site-intro bumper
// and a "&bot" trap. Parsing those made the player open with the intro
// instead of the episode (reported from device logs). Only live sources count;
// after them come the clean source, an error fallback and a duplicate.
const gateHtml = [
  '<html><body>',
  "<!-- <video><source src='https://ct.animeheaven.me/video.mp4?INTROTOKEN&tok=9' type='video/mp4' onerror=\"xhr()\"></video>  -->",
  "<!-- <video><source src='https://ct.animeheaven.me/video.mp4?KEYAAA&bot' type='video/mp4' onerror=\"xhr()\"></video>  -->",
  "<video id='vid'>",
  "<source src='https://sr.animeheaven.me/video.mp4?KEYAAA&tok=1' type='video/mp4' onerror=\"xhr()\">",
  "<source src='https://ct.animeheaven.me/video.mp4?KEYAAA&tok=1&error' type='video/mp4' onerror=\"xhr()\">",
  "<source src='https://sr.animeheaven.me/video.mp4?KEYAAA&tok=1' type='video/mp4'>",
  '</video></body></html>'
].join('\n');

const requests = [];
let gateMode = 'ok';
global.fetch = async (url, init) => {
  const target = String(url);
  const options = init || {};
  requests.push({ url: target, options });
  if (options.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        'content-type': 'video/mp4',
        'content-disposition': 'inline; filename="[SubsPlease] Mock Show - 01 (1080p) [ABCDEF12].mkv.mp4"'
      }
    });
  }
  if (target.startsWith('https://animeheaven.me/search.php')) return html(searchHtml);
  if (target === 'https://animeheaven.me/') return html(homeHtml);
  if (target === 'https://animeheaven.me/anime.php?mockid1') return html(detailHtml);
  if (target === 'https://animeheaven.me/gate.php') {
    if (gateMode === 'challenge') return html('<title>Just a moment...</title>challenges.cloudflare.com');
    return html(gateHtml);
  }
  return html('not found', 404);
};

const provider = require('../providers/animeheaven.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
const source = manifest.sources.find((entry) => entry.id === 'animeheaven');

async function main() {
  assert.ok(source, 'AnimeHeaven must be registered in index.json');
  assert.deepEqual(provider.getInfo(), {
    name: source.name, lang: source.lang, baseUrl: 'https://animeheaven.me',
    logo: source.logo, type: source.type, version: source.version
  });
  assert.deepEqual(provider.getSettings().map((i) => i.key), source.settings.map((i) => i.key));
  assert.equal((provider.getInfo().logo.includes('http:') && !provider.getInfo().logo.includes('https:')), false);

  // Search + home parsing.
  const found = await provider.search('Solo Leveling', 1, {});
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 'hnqk1');
  assert.equal(found[0].title, 'Solo Leveling');
  assert.equal(found[0].cover, 'https://animeheaven.me/image.php?xwhio');
  assert.deepEqual(await provider.search('x', 2, {}), [], 'page 2 is out of range for this catalogue');

  const home = await provider.getHome({});
  assert.equal(home.length, 1);
  assert.equal(home[0].items[0].title, 'Mock Show');

  // Detail + episode identity round-trip.
  const detail = await provider.getDetail('mockid1', {});
  assert.equal(detail.title, 'Mock Show');
  assert.deepEqual(detail.genres, ['Action']);
  assert.equal(detail.episodes.length, 2);
  const ep1 = detail.episodes[0];
  assert.equal(ep1.number, 1);
  assert.equal(ep1.category, 'sub');
  assert.deepEqual(provider._parseEpisode(ep1.url),
    { id: 'mockid1', number: 1, key: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });

  // Gate called with the page-derived cookie; commented-out intro/bot
  // sources ignored, live MP4 sources deduped, clean source first.
  const streams = await provider.getVideoSources(ep1.url, {});
  assert.equal(streams.length, 2, 'duplicate source URLs must be removed');
  assert.ok(!streams.some((s) => s.url.includes('INTROTOKEN')), 'commented intro source must never be returned');
  assert.ok(!streams.some((s) => s.url.includes('&bot')), 'commented bot-trap source must never be returned');
  assert.equal(streams[0].url, 'https://sr.animeheaven.me/video.mp4?KEYAAA&tok=1',
    'first stream must be the live episode source, not the intro');
  const gateReq = requests.find((r) => r.url === 'https://animeheaven.me/gate.php');
  assert.equal(gateReq.options.headers.Cookie, 'key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(streams[0].container, 'mp4');
  assert.equal(streams[0].kind, 'sub');
  assert.equal(streams[0].quality, 'Auto', 'gate page states no quality; do not invent one');
  assert.ok(!requests.some((r) => r.options.method === 'HEAD'), 'no HEAD probe may delay resolution');
  assert.deepEqual(streams[0].subtitles, [], 'hardcoded subtitles mean no soft tracks');
  assert.match(streams[0].headers.Referer, /animeheaven\.me/);

  // A security-challenge page must reject gracefully, never pose as media.
  gateMode = 'challenge';
  assert.deepEqual(await provider.getVideoSources(ep1.url, {}), []);
  gateMode = 'ok';

  // Invalid episode ids settle empty instead of throwing.
  assert.deepEqual(await provider.getVideoSources('not-a-url', {}), []);
  assert.deepEqual(await provider.search('', 1, {}), []);

  console.log('AnimeHeaven mocked catalogue, gate-cookie, MP4 and challenge tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
