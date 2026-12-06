'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function html(body, status, url) {
  return {
    status: status || 200,
    url: url || 'https://aoifansub.ro/',
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: body
  };
}

function json(value, status, url) {
  return {
    status: status || 200,
    url: url || 'https://aoifansub.ro/search',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value)
  };
}

function rot13(value) {
  return value.replace(/[a-zA-Z]/g, function (c) {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
  });
}

function encodeVoe(config) {
  let text = Buffer.from(JSON.stringify(config), 'utf8').toString('base64');
  text = [...text].reverse().map(function (c) {
    return String.fromCharCode(c.charCodeAt(0) + 3);
  }).join('');
  text = Buffer.from(text, 'latin1').toString('base64');
  const junk = ['@$', '^^', '~@', '%?', '*~', '!!', '#&'];
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += text.charAt(i);
    if (i % 7 === 3) out += junk[(i >> 3) % junk.length];
  }
  return rot13(out);
}

const HOME_HTML = [
  '<html><body>',
  '<h2>New Episodes</h2>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648/episode-9"><img src="https://img.example/ep9.jpg" alt="Mock Anime"></a>',
  '<h2>Popular</h2>',
  '<section id="rail-popular-week">',
  '<a href="https://aoifansub.ro/anime/pop-show-61987"><img src="https://img.example/pop.jpg" alt="Pop Show"></a>',
  '</section>',
  '<section id="rail-popular-all">',
  '<a href="https://aoifansub.ro/anime/pop-show-61987"><img src="https://img.example/pop.jpg" alt="Pop Show"></a>',
  '</section>',
  '<h2>New Series</h2>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648"><img src="https://img.example/mock.jpg" alt="Mock Anime"></a>',
  '<h2>Airing Today</h2>',
  '</body></html>'
].join('');

const TRENDING_HTML = [
  '<html><body><main>',
  '<a href="https://aoifansub.ro/anime/trending-one-40456"><img src="https://img.example/t1.jpg" alt="Trending One"></a>',
  '<a href="https://aoifansub.ro/anime/trending-two-m283bf"><img src="https://img.example/t2.jpg" alt="Trending Two"></a>',
  '</main></body></html>'
].join('');

const SEARCH_HTML = [
  '<html><body><main>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648"><img src="https://img.example/mock.jpg" alt="Mock Anime"></a>',
  '</main></body></html>'
].join('');

const DETAIL_HTML = [
  '<html><body><main>',
  '<div class="relative mb-8 overflow-hidden rounded-2xl">',
  '<div class="absolute inset-0" style="background-image:url(\'https://img.example/banner.jpg\');"></div>',
  '<img src="https://img.example/cover.jpg" alt="Mock Anime">',
  '<h2>Mock Anime <span class="badge">SUB</span> <span class="badge">tv</span> <span class="badge">ONGOING</span></h2>',
  '<h3>Mock Anime English</h3>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648/episode-1">PLAY NOW</a>',
  '<p><strong>Release Date:</strong> 08 Jan 2024</p>',
  '<p><strong>Total Episodes:</strong> 12</p>',
  '<a href="/genre/action">Action</a><a href="/genre/fantasy">Fantasy</a>',
  '</div>',
  '<h2>Synopsis</h2><p>A test synopsis for Mock Anime.</p>',
  '<h2>Episodes</h2>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648/episode-2"><img src="https://img.example/e2.jpg"><p>Episode 2</p><p class="truncate text-sm text-slate-400">Second Step</p></a>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648/episode-1"><img src="https://img.example/e1.jpg"><p>Episode 1</p><p class="truncate text-sm text-slate-400">First Awakening</p></a>',
  '<a href="https://aoifansub.ro/anime/mock-anime-51648/episode-1"><img src="https://img.example/e1.jpg"><p>Episode 1</p></a>',
  '<h2>Comments</h2>',
  '<div wire:snapshot="{&quot;data&quot;:{&quot;animeMalId&quot;:&quot;51648&quot;}}"></div>',
  '</main></body></html>'
].join('');

const DETAIL_TMDB_HTML = [
  '<html><body><main>',
  '<div class="relative mb-8">',
  '<img src="https://img.example/bleach.jpg" alt="Bleach Movie">',
  '<h2>Bleach Movie <span>SUB</span> <span>movie</span></h2>',
  '<p><strong>Release Date:</strong> 25 Jul 2026</p>',
  '<p><strong>Total Episodes:</strong> 1</p>',
  '</div>',
  '<h2>Synopsis</h2><p>Movie synopsis.</p>',
  '<h2>Episodes</h2>',
  '<a href="https://aoifansub.ro/anime/bleach-movie-m283bf/episode-1"><img src="https://img.example/b1.jpg"><p>Episode 1</p></a>',
  '<h2>Comments</h2>',
  '</main></body></html>'
].join('');

const EPISODE_MULTI_HTML = [
  '<html><body>',
  '<button type="button" data-src="https://vidmoly.org/embed-abc.html" title="Vidmoly.org">1 · Vidmoly</button>',
  '<button type="button" data-src="https://voe.sx/e/def" title="Voe.sx">2 · Voe</button>',
  '<button type="button" data-src="https://rumble.com/embed/v123/?pub=4mjj9q" title="Rumble">3 · Rumble</button>',
  '<button type="button" data-src="https://sendvid.com/ghi" title="Sendvid">4 · Sendvid</button>',
  '<button type="button" data-src="https://www.mp4upload.com/embed-jkl.html" title="Mp4upload">5 · Mp4upload</button>',
  '<button type="button" data-src="https://mxdrop.sx/e/mno" title="MxDrop">6 · Mxdrop</button>',
  '<button type="button" data-src="https://streamtape.com/v/pqr/video.mp4" title="Streamtape">7 · Streamtape</button>',
  '<button type="button" data-src="https://player.abyssplayer.com/skipme" title="Player">8 · Player</button>',
  '<button type="button" data-src="https://vidmoly.org/embed-dead.html" title="Vidmoly Dead">9 · Dead</button>',
  '<iframe id="video-iframe" src="https://vidmoly.org/embed-abc.html"></iframe>',
  '</body></html>'
].join('');

const EPISODE_SINGLE_HTML = [
  '<html><body>',
  '<iframe class="h-full w-full" src="https://vidmoly.org/embed-single.html" id="video-iframe"></iframe>',
  '</body></html>'
].join('');

const MXDROP_PACKED = "eval(function(p,a,c,k,e,d){e=function(c){return c};if(!''.replace(/^/,String)){while(c--){d[c]=k[c]||c}k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1};while(c--){if(k[c]){p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c])}}return p}('1.7=\"//2.3/4/5.6?s=11\";1.8=\"https://2.3/9/5.10\";',10,12,'|MDCore|cdn|mxcontent.net|v2|mno|mp4|wurl|remotesub|subs|vtt|sig1'.split('|'),0,{}))";

const requests = [];
global.fetch = async function (url, options) {
  const target = String(url);
  requests.push({ url: target, options: options || {} });

  if (target === 'https://aoifansub.ro/') return html(HOME_HTML, 200, target);
  if (target === 'https://aoifansub.ro/trending-anime') return html(TRENDING_HTML, 200, target);
  if (target === 'https://aoifansub.ro/anime?q=mock') return html(SEARCH_HTML, 200, target);
  if (target === 'https://aoifansub.ro/anime?q=fallback') return html('<html><body><main></main></body></html>', 200, target);
  if (target === 'https://aoifansub.ro/search?q=fallback') {
    return json({
      results: [{
        title: 'Fallback Show',
        url: 'https://aoifansub.ro/anime/fallback-show-999',
        image: 'https://img.example/fb.jpg',
        year: '2025'
      }]
    }, 200, target);
  }
  if (target === 'https://aoifansub.ro/anime?q=none') return html('<html><body><main></main></body></html>', 200, target);
  if (target === 'https://aoifansub.ro/search?q=none') return json({ results: [] }, 200, target);
  if (target === 'https://aoifansub.ro/anime/mock-anime-51648') return html(DETAIL_HTML, 200, target);
  if (target === 'https://aoifansub.ro/anime/bleach-movie-m283bf') return html(DETAIL_TMDB_HTML, 200, target);
  if (target === 'https://aoifansub.ro/anime/mock-anime-51648/episode-1') return html(EPISODE_MULTI_HTML, 200, target);
  if (target === 'https://aoifansub.ro/anime/bleach-movie-m283bf/episode-1') return html(EPISODE_SINGLE_HTML, 200, target);

  if (target === 'https://vidmoly.org/embed-abc.html') {
    return html("var baseTracks = [{ file: '/slides.jpg', kind: 'thumbnails' }, { file: 'https://vidmoly.org/subs/ro.vtt', kind: 'captions', label: 'Română' }]; player.setup({ sources: [{ file: 'https://cdn.vm.example/abc/master.m3u8' }], tracks: baseTracks });", 200, target);
  }
  if (target === 'https://vidmoly.org/embed-single.html') {
    return html("player.setup({ sources: [{ file: 'https://cdn.vm.example/single/master.m3u8' }] });", 200, target);
  }
  if (target === 'https://vidmoly.org/embed-dead.html') return html('Not found', 404, target);
  if (target === 'https://voe.sx/e/def') {
    return html("<script>window.location.href = 'https://voe-mirror.example/e/def';</script>", 200, target);
  }
  if (target === 'https://voe-mirror.example/e/def') {
    const payload = encodeVoe({
      source: 'https://cdn.voe.example/def/master.m3u8',
      captions: [{ file: 'https://cdn.voe.example/def/ro.srt', label: 'Romanian' }]
    });
    return html('<html><script type="application/json">' + JSON.stringify([payload]) + '</script></html>', 200, target);
  }
  if (target === 'https://rumble.com/embed/v123/?pub=4mjj9q') {
    return html('{"hls":{"url":"https:\\/\\/rumble.com\\/hls-vod\\/v123\\/playlist.m3u8"},"cc":{"ro":{"path":"https:\\/\\/rumble.com\\/subs\\/ro.vtt","language":"Romanian"}},"loaded":1}', 200, target);
  }
  if (target === 'https://sendvid.com/ghi') {
    return html('<video><source src="https://videos4.sendvid.com/ghi.mp4?valid=1" type="video/mp4" id="video_source"/></video>', 200, target);
  }
  if (target === 'https://www.mp4upload.com/embed-jkl.html') {
    return html('<video src="https://a3.mp4upload.com:183/d/jkl/video.mp4" preload="metadata"></video>', 200, target);
  }
  if (target === 'https://mxdrop.sx/e/mno') {
    return html('<script>' + MXDROP_PACKED + '</script>', 200, 'https://mxdrop.click/e/mno');
  }
  if (target === 'https://streamtape.com/v/pqr/video.mp4') {
    return html('<div id="norobotlink" style="display:none;">bad</div><script>document.getElementById(\'norobotlink\').innerHTML = \'//streamta\' + (\'xcdpe.com/get_video?id=pqr&token=abc\').substring(1).substring(2);</script>', 200, target);
  }
  return html('Not found', 404, target);
};

const provider = require('../providers/aoifansub.js');

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8'));
  const entry = manifest.sources.find(function (s) { return s.id === 'aoifansub'; });
  assert.ok(entry, 'index.json entry for aoifansub must exist');
  assert.equal(provider.version, entry.version);
  assert.deepEqual(provider.getInfo(), {
    name: 'AoiFansub',
    lang: 'ro',
    baseUrl: 'https://aoifansub.ro',
    logo: entry.logo,
    type: 'anime',
    version: entry.version
  });
  assert.deepEqual(provider.getSettings(), []);

  // Home + Popular
  const home = await provider.getHome({});
  assert.equal(home.length, 3);
  assert.equal(home[0].title, 'Popular');
  assert.equal(home[0].items[0].id, 'pop-show-61987');
  assert.equal(home[2].title, 'New Episodes');
  assert.equal(home[2].items[0].url, 'https://aoifansub.ro/anime/mock-anime-51648');

  const pop = await provider.popular({ page: 1 });
  assert.equal(pop.length, 2);
  assert.equal(pop[0].malId, 40456);
  assert.equal(pop[1].malId, null);

  // Search (catalog, fallback JSON, empty query, empty results)
  assert.deepEqual(await provider.search('', 1, {}), []);
  const s1 = await provider.search('mock', 1, {});
  assert.equal(s1.length, 1);
  assert.equal(s1[0].id, 'mock-anime-51648');

  const sFallback = await provider.search('fallback', 1, {});
  assert.equal(sFallback.length, 1);
  assert.equal(sFallback[0].title, 'Fallback Show');
  assert.equal(sFallback[0].malId, 999);

  assert.deepEqual(await provider.search('none', 1, {}), []);

  // Detail & chronological deduplicated episodes + malId
  const detail = await provider.getDetail('https://aoifansub.ro/anime/mock-anime-51648', {});
  assert.equal(detail.title, 'Mock Anime');
  assert.equal(detail.englishTitle, 'Mock Anime English');
  assert.equal(detail.cover, 'https://img.example/cover.jpg');
  assert.equal(detail.banner, 'https://img.example/banner.jpg');
  assert.equal(detail.description, 'A test synopsis for Mock Anime.');
  assert.deepEqual(detail.genres, ['Action', 'Fantasy']);
  assert.equal(detail.year, '2024');
  assert.equal(detail.status, 'ongoing');
  assert.equal(detail.malId, 51648);
  assert.equal(detail.episodes.length, 2);
  assert.equal(detail.episodes[0].number, 1);
  assert.equal(detail.episodes[0].title, 'First Awakening');
  assert.equal(detail.episodes[1].number, 2);
  assert.equal(detail.episodes[1].title, 'Second Step');

  const tmdbDetail = await provider.getDetail('bleach-movie-m283bf', {});
  assert.equal(tmdbDetail.malId, null);
  assert.equal(tmdbDetail.status, 'completed');

  const eps = await provider.getEpisodes('mock-anime-51648', {});
  assert.equal(eps.length, 2);
  assert.equal(await provider.getDetail('https://aoifansub.ro', {}), null);

  // Multi-host stream + subtitle extraction + dead-mirror resilience
  const streams = await provider.getVideoSources(detail.episodes[0].url, false);
  assert.equal(streams.length, 7);

  const byLabel = Object.fromEntries(streams.map(function (s) { return [s.label, s]; }));
  assert.equal(byLabel.Vidmoly.url, 'https://cdn.vm.example/abc/master.m3u8');
  assert.equal(byLabel.Vidmoly.container, 'hls');
  assert.equal(byLabel.Vidmoly.headers.Referer, 'https://vidmoly.org/');
  assert.equal(byLabel.Vidmoly.subtitles.length, 1);
  assert.equal(byLabel.Vidmoly.subtitles[0].lang, 'ro');
  assert.equal(byLabel.Vidmoly.subtitles[0].format, 'vtt');
  assert.equal(byLabel.Vidmoly.subtitles[0].default, true);

  assert.equal(byLabel.VOE.url, 'https://cdn.voe.example/def/master.m3u8');
  assert.equal(byLabel.VOE.headers.Referer, 'https://voe-mirror.example/e/def');
  assert.equal(byLabel.VOE.headers.Origin, 'https://voe-mirror.example');
  assert.equal(byLabel.VOE.subtitles[0].lang, 'ro');
  assert.equal(byLabel.VOE.subtitles[0].format, 'srt');

  assert.equal(byLabel.Rumble.url, 'https://rumble.com/hls-vod/v123/playlist.m3u8');
  assert.equal(byLabel.Rumble.headers.Referer, 'https://rumble.com/');
  assert.equal(byLabel.Rumble.subtitles[0].url, 'https://rumble.com/subs/ro.vtt');

  assert.equal(byLabel.Sendvid.url, 'https://videos4.sendvid.com/ghi.mp4?valid=1');
  assert.equal(byLabel.Sendvid.container, 'mp4');
  assert.equal(byLabel.Sendvid.headers.Referer, 'https://sendvid.com/');

  assert.equal(byLabel.Mp4upload.url, 'https://a3.mp4upload.com:183/d/jkl/video.mp4');
  assert.equal(byLabel.Mp4upload.headers.Referer, 'https://www.mp4upload.com/');

  assert.equal(byLabel.MxDrop.url, 'https://cdn.mxcontent.net/v2/mno.mp4?s=sig1');
  assert.equal(byLabel.MxDrop.headers.Referer, 'https://mxdrop.click/e/mno');
  assert.equal(byLabel.MxDrop.subtitles[0].url, 'https://cdn.mxcontent.net/subs/mno.vtt');

  assert.equal(byLabel.Streamtape.url, 'https://streamtape.com/get_video?id=pqr&token=abc&stream=1');
  assert.equal(byLabel.Streamtape.headers.Referer, 'https://streamtape.com/');

  // Single-server iframe fallback without buttons
  const singleStreams = await provider.getStreams(tmdbDetail.episodes[0].url, true);
  assert.equal(singleStreams.length, 1);
  assert.equal(singleStreams[0].url, 'https://cdn.vm.example/single/master.m3u8');

  // Invalid episode URL settles cleanly
  assert.deepEqual(await provider.getVideoSources('https://aoifansub.ro/invalid', true), []);
  assert.ok(requests.every(function (r) { return r.url.startsWith('https://'); }));

  console.log('AoiFansub mocked catalogue, detail, episodes, and multi-host stream tests passed.');
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
