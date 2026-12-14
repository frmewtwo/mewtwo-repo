// H-Pack (8-in-1) provider for Zangetsu Desktop (QuickJS / js_harness).
// Combines Tier 1-3 sources:
//   oppai.stream, hentaverse.com, hentaiocean.com, haho.moe, hentaibros.net,
//   hentaimama.io, hanimu.tv, hstream.moe

var SOURCE_ID = 'hpack';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var SITES = {
  oppai:      'https://oppai.stream',
  hentaverse: 'https://hentaverse.com',
  ocean:      'https://hentaiocean.com',
  haho:       'https://haho.moe',
  bros:       'https://hentaibros.net',
  mama:       'https://hentaimama.io',
  hanimu:     'https://hanimu.tv',
  hstream:    'https://hstream.moe'
};

var HV_API = 'https://apiv2.hentaverse.com/api/v1/content';
var HV_CDN = 'https://cdn.hentaverse.com/';

function getInfo() {
  return {
    name: 'H-Pack (8-in-1)',
    lang: 'en',
    baseUrl: SITES.oppai,
    logo: SITES.oppai + '/assets/logo/favicon-32x32.png',
    type: 'anime',
    version: '1.2.2'
  };
}

// ---------------------------------------------------------------------------
// Helpers (ES5 / QuickJS safe)
// ---------------------------------------------------------------------------

function _headers(ref, extra) {
  var h = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (ref) h['Referer'] = ref;
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
    }
  }
  return h;
}

function _getFull(url, ref, extra, timeoutMs) {
  return fetch(url, {
    method: 'GET',
    headers: _headers(ref, extra),
    timeoutMs: timeoutMs || 18000
  }).then(function (r) {
    if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : 0) + ' ' + url);
    return r;
  });
}

function _get(url, ref, extra, timeoutMs) {
  return _getFull(url, ref, extra, timeoutMs).then(function (r) { return r.body || ''; });
}

function _headOk(url, ref) {
  return fetch(url, {
    method: 'HEAD',
    headers: _headers(ref),
    timeoutMs: 4000
  }).then(function (r) {
    return !!(r && (r.status === 200 || r.status === 206));
  }).catch(function () { return false; });
}

function _decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

// The Zangetsu host injects htmlText(); standalone Node/QuickJS harnesses may not.
// Delegate to the host when present so behaviour inside the app is unchanged.
function _htmlText(value) {
  if (typeof htmlText === 'function') return htmlText(value);
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function _cleanTitle(s) {
  return _htmlText(_decodeEntities(s))
    .replace(/\s*[\|\u2014\u2013-]\s*(?:Oppai\.Stream|Hentai AHO Streaming|Hentai Ocean|Hentai Bros|Hentaimama).*$/i, '')
    .replace(/^Watch\s+/i, '')
    .replace(/\s+Hentai\s+(?:Online\s+Free|Episode\s+\d+).*$/i, '')
    .replace(/\s+Hentai\s*-\s*All\s+\d+\s+Episodes.*$/i, '')
    .trim();
}

function _seriesTitleFromEp(title) {
  return _cleanTitle(title)
    .replace(/\s*(?:-|\u2013)?\s*(?:Episode|Ep\.?)\s*\d+.*$/i, '')
    .replace(/\s*-\s*\d+\s*$/, '')
    .replace(/\s+\d+\s*$/, '')
    .trim();
}

function _epNumFromText(text, fallback) {
  var m = String(text || '').match(/(?:episode|ep\.?|\s-)(\d+(?:\.\d+)?)\b/i);
  if (m) return parseFloat(m[1]);
  m = String(text || '').match(/(\d+(?:\.\d+)?)\s*$/);
  if (m) return parseFloat(m[1]);
  return fallback || 1;
}

function _normKey(title) {
  return _seriesTitleFromEp(title)
    .toLowerCase()
    .replace(/\bthe animation\b/g, '')
    .replace(/\b(?:ova|batch|uncensored|censored|fixed sub|fixed|raw|sub|dub|japanese dub|4k|1080p|720p|hd)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

function _tokens(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function _matchesQuery(title, query) {
  var qToks = _tokens(query);
  if (!qToks.length) return true;
  var hay = _tokens(title).join(' ');
  for (var i = 0; i < qToks.length; i++) {
    if (hay.indexOf(qToks[i]) === -1) return false;
  }
  return true;
}

function _matchesWholeWords(text, query) {
  var qToks = _tokens(query);
  if (!qToks.length) return true;
  var padded = ' ' + _tokens(text).join(' ') + ' ';
  for (var i = 0; i < qToks.length; i++) {
    if (padded.indexOf(' ' + qToks[i] + ' ') === -1) return false;
  }
  return true;
}

function _stripUncensoredTag(title) {
  return String(title || '').replace(/\s*\[uncensored\]/gi, '').trim();
}

function _tagTitle(title, uncensored) {
  var t = String(title || '').trim();
  if (!t || !uncensored) return t;
  if (/\buncensored\b/i.test(t)) return t;
  return t + ' [Uncensored]';
}

function _hasUncensoredGenre(genres) {
  if (!genres) return false;
  for (var i = 0; i < genres.length; i++) {
    if (/\buncensored\b/i.test(String(genres[i]))) return true;
  }
  return false;
}

function _matchScore(title, query) {
  var nt = _tokens(_seriesTitleFromEp(title)).join(' ');
  var nq = _tokens(query).join(' ');
  if (!nq) return 0;
  if (nt === nq) return 100;
  if (nt.indexOf(nq) === 0) return 70;
  if (nt.indexOf(nq) !== -1) return 40;
  return _matchesQuery(title, query) ? 10 : 0;
}

function _encodeMulti(refs) {
  return 'multi://' + encodeURIComponent(JSON.stringify(refs));
}

function _decodeMulti(url) {
  var raw = String(url || '');
  if (raw.indexOf('multi://') === 0) {
    try {
      var arr = JSON.parse(decodeURIComponent(raw.slice(8)));
      if (Array.isArray(arr)) return arr;
    } catch (e) {}
  }
  var s = _detectSite(raw);
  return s ? [{ s: s, u: raw }] : [];
}

function _detectSite(url) {
  var u = String(url || '').toLowerCase();
  if (u.indexOf('oppai.stream') !== -1) return 'oppai';
  if (u.indexOf('hentaverse.com') !== -1) return 'hentaverse';
  if (u.indexOf('hentaiocean.com') !== -1) return 'ocean';
  if (u.indexOf('haho.moe') !== -1) return 'haho';
  if (u.indexOf('hentaibros.net') !== -1) return 'bros';
  if (u.indexOf('hentaimama.io') !== -1) return 'mama';
  if (u.indexOf('hanimu.tv') !== -1) return 'hanimu';
  if (u.indexOf('hstream.moe') !== -1) return 'hstream';
  return null;
}

function _settle(jobs, deadlineMs) {
  return new Promise(function (resolve) {
    var out = new Array(jobs.length);
    var left = jobs.length;
    var done = false;
    var timer = null;
    function finish() {
      if (done) return;
      done = true;
      if (timer != null) { clearTimeout(timer); timer = null; }
      resolve(out);
    }
    if (left === 0) { resolve(out); return; }
    for (var i = 0; i < jobs.length; i++) {
      (function (idx) {
        Promise.resolve(jobs[idx])
          .then(function (v) { out[idx] = { ok: true, value: v }; })
          .catch(function (e) { out[idx] = { ok: false, error: String(e) }; })
          .then(function () {
            left -= 1;
            if (left === 0) finish();
          });
      })(i);
    }
    if (deadlineMs > 0) timer = setTimeout(finish, deadlineMs);
  });
}

function _parseHtmlTracks(html, baseUrl) {
  var subs = [];
  var seen = {};
  var re = /<track\b[^>]*>/gi;
  var m;
  while ((m = re.exec(String(html || ''))) !== null) {
    var tag = m[0];
    var kindM = tag.match(/kind=["']([^"']+)["']/i);
    if (kindM && kindM[1].toLowerCase() !== 'subtitles' && kindM[1].toLowerCase() !== 'captions') continue;
    var srcM = tag.match(/src=["']([^"']+)["']/i);
    if (!srcM) continue;
    var u = absUrl(_decodeEntities(srcM[1]), baseUrl);
    if (seen[u]) continue;
    seen[u] = 1;
    var langM = tag.match(/srclang=["']([^"']+)["']/i);
    var lblM = tag.match(/label=["']([^"']+)["']/i);
    var lang = langM ? langM[1] : 'en';
    var fmt = /\.ass(?:\?|$)/i.test(u) ? 'ass' : (/\.srt(?:\?|$)/i.test(u) ? 'srt' : 'vtt');
    subs.push({
      url: u,
      lang: lang,
      label: lblM ? lblM[1] : lang.toUpperCase(),
      format: fmt,
      'default': /\bdefault\b/i.test(tag) || lang === 'en'
    });
  }
  return subs;
}

function _mergeData(groups) {
  var byKey = {};
  var order = [];
  for (var g = 0; g < groups.length; g++) {
    var list = groups[g] || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.url || !it.title) continue;
      var baseTitle = _stripUncensoredTag(_seriesTitleFromEp(it.title) || it.title);
      var k = _normKey(baseTitle) || it.id;
      var isUnc = !!it.uncensored || /\buncensored\b/i.test(it.title);
      var refs = _decodeMulti(it.url);
      if (!byKey[k]) {
        byKey[k] = {
          id: k,
          title: baseTitle,
          cover: it.cover || null,
          uncensored: isUnc,
          refs: refs.slice()
        };
        order.push(k);
      } else {
        if (!byKey[k].cover && it.cover) byKey[k].cover = it.cover;
        if (isUnc) byKey[k].uncensored = true;
        for (var r = 0; r < refs.length; r++) {
          var dup = false;
          for (var e = 0; e < byKey[k].refs.length; e++) {
            if (byKey[k].refs[e].s === refs[r].s && byKey[k].refs[e].u === refs[r].u) { dup = true; break; }
          }
          if (!dup) byKey[k].refs.push(refs[r]);
        }
      }
    }
  }
  return { byKey: byKey, order: order };
}

function _toItems(mergedData, query) {
  var out = [];
  for (var i = 0; i < mergedData.order.length; i++) {
    var rec = mergedData.byKey[mergedData.order[i]];
    out.push({
      id: rec.id,
      title: _tagTitle(rec.title, rec.uncensored),
      cover: rec.cover,
      url: _encodeMulti(rec.refs),
      type: 'anime',
      sourceId: SOURCE_ID,
      _score: query ? (_matchScore(rec.title, query) + rec.refs.length * 5) : rec.refs.length
    });
  }
  if (query) {
    out.sort(function (a, b) { return b._score - a._score; });
  }
  for (var j = 0; j < out.length; j++) delete out[j]._score;
  return out;
}

function _upgradeListWithMerged(list, byKey) {
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    var k = _normKey(it.title) || it.id;
    var rec = byKey[k];
    var isUnc = !!it.uncensored || !!(rec && rec.uncensored) || /\buncensored\b/i.test(it.title);
    out.push({
      id: it.id,
      title: _tagTitle(_stripUncensoredTag(it.title), isUnc),
      cover: it.cover || (rec ? rec.cover : null),
      url: rec ? _encodeMulti(rec.refs) : it.url,
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Per-site Listing & Search Adapters (Tier 1-3: 8 Sites)
// ---------------------------------------------------------------------------

// 1. oppai.stream
function _oppaiSeriesFromWatch(watchUrl) {
  var m = String(watchUrl).match(/\/watch\/([^/?#]+)/i);
  if (!m) return watchUrl;
  var slug = decodeURIComponent(m[1]).replace(/-\d+$/, '');
  return SITES.oppai + '/series/' + encodeURIComponent(slug);
}

function _oppaiParseCards(html) {
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="(https:\/\/oppai\.stream\/watch\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var watchUrl = m[1].replace(/\/from\/[^/?#]+$/, '');
    var block = m[2];
    var titleM = block.match(/alt="([^"]*?)\s+thumbnail"/i)
              || block.match(/class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/font>/i)
              || block.match(/class="[^"]*ep-title[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    var rawTitle = titleM ? titleM[1] : decodeURIComponent(watchUrl.split('/watch/')[1] || '').replace(/-\d+$/, '');
    var title = _seriesTitleFromEp(rawTitle);
    if (!title) continue;
    var sUrl = _oppaiSeriesFromWatch(watchUrl);
    if (seen[sUrl]) continue;
    seen[sUrl] = 1;
    var imgM = block.match(/data-src="([^"]+)"/i) || block.match(/src="(https:\/\/[^"]*myspacecat[^"]+)"/i);
    out.push({
      id: _normKey(title),
      title: title,
      cover: imgM ? imgM[1] : null,
      uncensored: /\buncensored\b/i.test(rawTitle) || /\/category\/uncensored\b/i.test(block),
      url: _encodeMulti([{ s: 'oppai', u: sUrl }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

var _oppaiUncDone = false;
var _oppaiUncInflight = null;
var _oppaiUncMap = {};

function _oppaiLoadUncensored() {
  if (_oppaiUncDone) return Promise.resolve(_oppaiUncMap);
  if (_oppaiUncInflight) return _oppaiUncInflight;
  _oppaiUncInflight = _get(SITES.oppai + '/category/uncensored', SITES.oppai + '/', null, 4000).then(function (html) {
    var cards = _oppaiParseCards(html);
    for (var i = 0; i < cards.length; i++) {
      if (cards[i] && cards[i].id) _oppaiUncMap[cards[i].id] = true;
    }
    _oppaiUncDone = true;
    _oppaiUncInflight = null;
    return _oppaiUncMap;
  }).catch(function () {
    _oppaiUncInflight = null;
    return _oppaiUncMap;
  });
  return _oppaiUncInflight;
}

function _oppaiApplyUnc(cards) {
  for (var i = 0; i < cards.length; i++) {
    if (cards[i] && cards[i].id && _oppaiUncMap[cards[i].id]) cards[i].uncensored = true;
  }
  return cards;
}

function _oppaiHome() {
  return _settle([
    _get(SITES.oppai + '/', SITES.oppai + '/', null, 10000).then(_oppaiParseCards),
    _oppaiLoadUncensored()
  ], 10000).then(function (res) {
    var cards = res[0] && res[0].ok ? res[0].value : [];
    return _oppaiApplyUnc(cards);
  });
}

function _oppaiSearch(query) {
  return _settle([
    fetch(SITES.oppai + '/api/search.php', {
      method: 'POST',
      headers: _headers(SITES.oppai + '/search', { 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: 'text=' + encodeURIComponent(query) + '&order=recent&limit=36&page=1',
      timeoutMs: 9000
    }).then(function (r) {
      if (!r || !r.ok) return [];
      return _oppaiParseCards(r.body || '');
    }),
    _oppaiLoadUncensored()
  ], 9000).then(function (res) {
    var cards = res[0] && res[0].ok ? res[0].value : [];
    return _oppaiApplyUnc(cards);
  });
}

// 2. hentaverse.com
function _hvHome() {
  return _get(HV_API + '/series?page=1', SITES.hentaverse + '/', { Origin: SITES.hentaverse }, 10000).then(function (body) {
    var j = JSON.parse(body || '{}');
    var items = (j && j.data && j.data.items) || [];
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.slug) continue;
      out.push({
        id: it.slug,
        title: it.name || it.slug,
        cover: it.image ? HV_CDN + it.image : null,
        url: _encodeMulti([{ s: 'hentaverse', u: SITES.hentaverse + '/hentai/' + it.slug }]),
        type: 'anime',
        sourceId: SOURCE_ID
      });
    }
    return out;
  });
}

function _hvSearch(query) {
  return _get(HV_API + '/search?q=' + encodeURIComponent(query), SITES.hentaverse + '/', { Origin: SITES.hentaverse }, 9000).then(function (body) {
    var j = JSON.parse(body || '{}');
    var res = (j && j.data && j.data.results) || {};
    var series = res.series || [];
    var videos = res.videos || [];
    var out = [];
    var seen = {};
    for (var i = 0; i < series.length; i++) {
      var s = series[i];
      if (!s || !s.slug || seen[s.slug]) continue;
      var sHay = (s.name || '') + ' ' + ((s.alternativeNames || []).join(' '));
      if (!_matchesQuery(sHay, query)) continue;
      seen[s.slug] = 1;
      out.push({
        id: s.slug,
        title: s.name || s.slug,
        cover: s.image ? HV_CDN + s.image : null,
        url: _encodeMulti([{ s: 'hentaverse', u: SITES.hentaverse + '/hentai/' + s.slug }]),
        type: 'anime',
        sourceId: SOURCE_ID
      });
    }
    for (var k = 0; k < videos.length; k++) {
      var v = videos[k];
      if (!v || !v.slug) continue;
      var vTitle = _seriesTitleFromEp(v.title || v.slug);
      if (!_matchesQuery(vTitle, query)) continue;
      var sSlug = v.slug.replace(/-episode-\d+.*$/i, '');
      if (seen[sSlug]) continue;
      seen[sSlug] = 1;
      var vUnc = /\buncensored\b/i.test(vTitle) || /<mark>uncensored<\/mark>/i.test(JSON.stringify(v.highlights || ''));
      out.push({
        id: sSlug,
        title: vTitle,
        cover: v.thumbnail ? HV_CDN + v.thumbnail : null,
        uncensored: vUnc,
        url: _encodeMulti([{ s: 'hentaverse', u: SITES.hentaverse + '/video/' + v.slug }]),
        type: 'anime',
        sourceId: SOURCE_ID
      });
    }
    return out;
  });
}

// 3. hentaiocean.com
function _oceanParseCards(html) {
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="((?:https:\/\/hentaiocean\.com)?\/watch\/[^"]+)"[^>]*class="[^"]*cell card[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var epUrl = absUrl(m[1], SITES.ocean);
    var block = m[2];
    var titleM = block.match(/<p[^>]*class="[^"]*subtitle[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || block.match(/alt="([^"]+)"/i);
    var rawTitle = titleM ? _htmlText(titleM[1]) : '';
    var title = _seriesTitleFromEp(rawTitle);
    if (!title) continue;
    var key = _normKey(title);
    if (seen[key]) continue;
    seen[key] = 1;
    var imgM = block.match(/<img[^>]+src="([^"]+)"/i);
    out.push({
      id: key,
      title: title,
      cover: imgM ? absUrl(imgM[1], SITES.ocean) : null,
      url: _encodeMulti([{ s: 'ocean', u: epUrl }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

var _oceanHomeCache = null;
function _oceanHome() {
  return _get(SITES.ocean + '/', SITES.ocean + '/', null, 10000).then(function (h) {
    var cards = _oceanParseCards(h);
    if (cards.length) _oceanHomeCache = cards;
    return cards;
  });
}

var _oceanExploreCache = null;
var _oceanExploreInflight = null;
function _oceanSearch(query) {
  var p;
  if (_oceanExploreCache) {
    p = Promise.resolve(_oceanExploreCache);
  } else {
    if (!_oceanExploreInflight) {
      _oceanExploreInflight = _get(SITES.ocean + '/explore', SITES.ocean + '/', null, 20000)
        .then(function (h) {
          var cards = _oceanParseCards(h);
          if (cards.length) _oceanExploreCache = cards;
          _oceanExploreInflight = null;
          return cards;
        })
        .catch(function () {
          _oceanExploreInflight = null;
          return _oceanHomeCache || [];
        });
    }
    p = _oceanExploreInflight;
  }
  return p.then(function (cards) {
    var out = [];
    for (var i = 0; i < cards.length; i++) {
      if (_matchesQuery(cards[i].title, query)) out.push(cards[i]);
    }
    return out.slice(0, 30);
  });
}

// 4. haho.moe
function _hahoParseCards(html) {
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="(https:\/\/haho\.moe\/anime\/[a-z0-9]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var u = m[1];
    if (seen[u]) continue;
    var fullTag = m[0];
    var block = m[2];
    var titleM = fullTag.match(/title="([^"]+)"/i) || block.match(/class="thumb-title"[^>]*>([\s\S]*?)<\/span>/i) || block.match(/alt="([^"]+)"/i);
    if (!titleM) continue;
    var title = _cleanTitle(titleM[1]);
    if (!title) continue;
    seen[u] = 1;
    var imgM = block.match(/<img[^>]+src="([^"]+)"/i);
    out.push({
      id: _normKey(title),
      title: title,
      cover: imgM ? absUrl(imgM[1], SITES.haho) : null,
      url: _encodeMulti([{ s: 'haho', u: u }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

function _hahoHome() {
  return _get(SITES.haho + '/', SITES.haho + '/', null, 18000).then(_hahoParseCards);
}

function _hahoSearch(query) {
  return _get(SITES.haho + '/anime?q=' + encodeURIComponent(query), SITES.haho + '/', null, 18000).then(function (h) {
    var cards = _hahoParseCards(h);
    var out = [];
    for (var i = 0; i < cards.length; i++) {
      if (_matchesQuery(cards[i].title, query)) out.push(cards[i]);
    }
    return out;
  });
}

// 5. hentaibros.net
function _brosParseCards(html, filterQuery) {
  var endIdx = html.indexOf('<aside');
  var slice = endIdx !== -1 ? html.slice(0, endIdx) : html;
  var out = [];
  var seen = {};
  var re = /<article[^>]*>([\s\S]*?)<\/article>/gi;
  var m;
  while ((m = re.exec(slice)) !== null) {
    var art = m[0];
    var linkM = art.match(/<a[^>]+href="(https:\/\/hentaibros\.net\/[^"]+)"[^>]*title="([^"]+)"/i)
             || art.match(/<a[^>]+href="(https:\/\/hentaibros\.net\/[^"]+)"/i);
    if (!linkM) continue;
    var u = linkM[1];
    if (u.indexOf('/anime/') !== -1 || u.indexOf('/tag/') !== -1) continue;
    var rawTitle = linkM[2] ? linkM[2] : '';
    if (!rawTitle) {
      var altM = art.match(/alt="([^"]+)"/i);
      rawTitle = altM ? altM[1] : '';
    }
    var title = _seriesTitleFromEp(rawTitle);
    if (!title) continue;
    if (filterQuery && !_matchesQuery(title, filterQuery)) continue;
    var key = _normKey(title);
    if (seen[key]) continue;
    seen[key] = 1;
    var thumbM = art.match(/data-main-thumb="([^"]+)"/i) || art.match(/<img[^>]+src="([^"]+)"/i);
    out.push({
      id: key,
      title: title,
      cover: thumbM ? thumbM[1] : null,
      uncensored: /\btag-uncensored\b/i.test(art) || /\buncensored\b/i.test(rawTitle),
      url: _encodeMulti([{ s: 'bros', u: u }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

function _brosHome() {
  return _get(SITES.bros + '/', SITES.bros + '/', null, 10000).then(function (h) { return _brosParseCards(h, null); });
}

function _brosSearch(query) {
  return _get(SITES.bros + '/?s=' + encodeURIComponent(query), SITES.bros + '/', null, 9000).then(function (h) {
    return _brosParseCards(h, query);
  });
}

// 6. hentaimama.io
function _mamaParseCards(html, filterQuery) {
  var out = [];
  var seen = {};
  var re = /<article[^>]*>([\s\S]*?)<\/article>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var art = m[0];
    var linkM = art.match(/href="(https:\/\/hentaimama\.io\/(?:tvshows|episodes)\/[^"]+)"/i);
    if (!linkM) continue;
    var u = linkM[1];
    var altM = art.match(/alt="([^"]+)"/i) || art.match(/<h3[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    var rawTitle = altM ? _htmlText(_decodeEntities(altM[1])) : '';
    var title = _seriesTitleFromEp(rawTitle);
    if (!title) continue;
    if (filterQuery && !_matchesQuery(title, filterQuery)) continue;
    var key = _normKey(title);
    if (seen[key]) continue;
    seen[key] = 1;
    var imgM = art.match(/<img[^>]+src="([^"]+)"/i);
    out.push({
      id: key,
      title: title,
      cover: imgM ? imgM[1] : null,
      uncensored: /\/genre\/uncensored\//i.test(art) || /\buncensored\b/i.test(rawTitle),
      url: _encodeMulti([{ s: 'mama', u: u }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

function _mamaHome() {
  return _get(SITES.mama + '/', SITES.mama + '/', null, 10000).then(function (h) { return _mamaParseCards(h, null); });
}

function _mamaSearch(query) {
  return _get(SITES.mama + '/?s=' + encodeURIComponent(query), SITES.mama + '/', null, 10000).then(function (h) {
    return _mamaParseCards(h, query);
  });
}

// 7. hanimu.tv
var _hanimuCatPath = null;
var _hanimuCatCache = null;
var _hanimuCatInflight = null;
var _hanimuUncensoredMap = {};

function _hanimuParseHome(html) {
  var pathM = html.match(/src="(\/assets\/hea-catalog-0-[^"]+)"/i);
  if (pathM) _hanimuCatPath = pathM[1];
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="(\/hentai\/([^"]+))"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var epSlug = m[2];
    var title = _seriesTitleFromEp(_htmlText(m[3]));
    if (!title) continue;
    var sSlug = epSlug.replace(/-\d+$/, '');
    if (seen[sSlug]) continue;
    seen[sSlug] = 1;
    out.push({
      id: _normKey(title),
      title: title,
      cover: SITES.hanimu + '/stream/' + epSlug + '/media/cover.jpg',
      uncensored: !!_hanimuUncensoredMap[sSlug] || /\buncensored\b/i.test(title),
      url: _encodeMulti([{ s: 'hanimu', u: SITES.hanimu + '/series/' + sSlug }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

function _hanimuHome() {
  return _get(SITES.hanimu + '/', SITES.hanimu + '/', null, 10000).then(function (html) {
    var items = _hanimuParseHome(html);
    if (_hanimuCatCache) {
      for (var i = 0; i < items.length; i++) {
        var refs = _decodeMulti(items[i].url);
        var sSlug = refs[0] ? refs[0].u.split('/series/')[1] : '';
        if (sSlug && _hanimuUncensoredMap[sSlug]) items[i].uncensored = true;
      }
      return items;
    }
    return _settle([_hanimuLoadCatalog()], 3500).then(function () {
      for (var j = 0; j < items.length; j++) {
        var r2 = _decodeMulti(items[j].url);
        var sl = r2[0] ? r2[0].u.split('/series/')[1] : '';
        if (sl && _hanimuUncensoredMap[sl]) items[j].uncensored = true;
      }
      return items;
    });
  });
}

function _hanimuLoadCatalog() {
  if (_hanimuCatCache) return Promise.resolve(_hanimuCatCache);
  if (_hanimuCatInflight) return _hanimuCatInflight;
  var pathP = _hanimuCatPath
    ? Promise.resolve(_hanimuCatPath)
    : _get(SITES.hanimu + '/', SITES.hanimu + '/', null, 10000).then(function (h) {
        var m = h.match(/src="(\/assets\/hea-catalog-0-[^"]+)"/i);
        if (m) _hanimuCatPath = m[1];
        return _hanimuCatPath;
      });
  _hanimuCatInflight = pathP.then(function (p) {
    if (!p) return [];
    return _get(SITES.hanimu + p, SITES.hanimu + '/', null, 15000).then(function (js) {
      var list = [];
      var bySlugIdx = {};
      var re = /\{\s*slug:"([^"]+)",title:"([^"]+)"(?:,titles:\{([^}]*)\})?,series:\{slug:"([^"]+)",name:"([^"]+)"/g;
      var m;
      while ((m = re.exec(js)) !== null) {
        var sSlug = m[4];
        var nextIdx = js.indexOf(',[', re.lastIndex);
        var tail = js.slice(re.lastIndex, nextIdx !== -1 ? Math.min(nextIdx, re.lastIndex + 700) : re.lastIndex + 700);
        var isUnc = /censored:false/i.test(tail) || /credits:\{[^}]*uncensored/i.test(tail) || /\buncensored\b/i.test(m[2] + ' ' + m[5]);
        if (isUnc) _hanimuUncensoredMap[sSlug] = true;
        if (bySlugIdx[sSlug] != null) {
          if (isUnc) list[bySlugIdx[sSlug]].uncensored = true;
          continue;
        }
        var engM = m[3] ? m[3].match(/english:"([^"]*)"/) : null;
        bySlugIdx[sSlug] = list.length;
        list.push({
          id: _normKey(m[5] || sSlug),
          title: m[5] || _seriesTitleFromEp(m[2]),
          english: engM ? engM[1] : '',
          uncensored: isUnc,
          cover: SITES.hanimu + '/stream/' + m[1] + '/media/cover.jpg',
          url: _encodeMulti([{ s: 'hanimu', u: SITES.hanimu + '/series/' + sSlug }]),
          type: 'anime',
          sourceId: SOURCE_ID
        });
      }
      if (list.length) _hanimuCatCache = list;
      _hanimuCatInflight = null;
      return list;
    });
  }).catch(function () {
    _hanimuCatInflight = null;
    return [];
  });
  return _hanimuCatInflight;
}

function _hanimuSearch(query) {
  var qSlug = _normKey(query);
  var directP = qSlug
    ? _get(SITES.hanimu + '/series/' + encodeURIComponent(qSlug), SITES.hanimu + '/', null, 5000).then(function (h) {
        if (h.indexOf('href="/hentai/') === -1) return null;
        var t = _cleanTitle(_metaTag(h, 'og:title') || query);
        var cov = _metaTag(h, 'og:image');
        if (cov) cov = cov.replace('/media/still.jpg', '/media/cover.jpg');
        return {
          id: qSlug,
          title: t || query,
          uncensored: !!_hanimuUncensoredMap[qSlug] || /\buncensored\b/i.test(t),
          cover: cov,
          url: _encodeMulti([{ s: 'hanimu', u: SITES.hanimu + '/series/' + qSlug }]),
          type: 'anime',
          sourceId: SOURCE_ID
        };
      }).catch(function () { return null; })
    : Promise.resolve(null);

  return Promise.all([_hanimuLoadCatalog(), directP]).then(function (pair) {
    var list = pair[0] || [];
    var directHit = pair[1];
    if (directHit && _hanimuUncensoredMap[qSlug]) directHit.uncensored = true;
    var out = directHit ? [directHit] : [];
    var seen = {};
    if (directHit) seen[directHit.id] = 1;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (seen[it.id]) continue;
      if (_matchesQuery(it.title, query) || (it.english && _matchesWholeWords(it.english, query))) {
        seen[it.id] = 1;
        out.push({
          id: it.id,
          title: it.title,
          uncensored: !!it.uncensored,
          cover: it.cover,
          url: it.url,
          type: 'anime',
          sourceId: SOURCE_ID
        });
      }
    }
    return out.slice(0, 30);
  });
}

// 8. hstream.moe
function _hstreamParseCards(html, filterQuery) {
  var out = [];
  var seen = {};
  var re = /<a[^>]+href="(https:\/\/hstream\.moe\/hentai\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var epUrl = m[1];
    var block = m[2];
    var imgM = block.match(/<img[^>]+src="([^"]+)"[^>]*alt="([^"]+)"/i)
            || block.match(/<img[^>]+alt="([^"]+)"[^>]*src="([^"]+)"/i);
    if (!imgM) continue;
    var isSrcFirst = /<img[^>]+src=/i.test(imgM[0].slice(0, 30));
    var rawImg = isSrcFirst ? imgM[1] : imgM[2];
    var rawTitle = isSrcFirst ? imgM[2] : imgM[1];
    var title = _seriesTitleFromEp(rawTitle);
    if (!title) continue;
    if (filterQuery && !_matchesQuery(title, filterQuery)) continue;
    var key = _normKey(title);
    if (seen[key]) continue;
    seen[key] = 1;
    out.push({
      id: key,
      title: title,
      cover: absUrl(rawImg, SITES.hstream),
      uncensored: /alt="Uncensored"|\buncensored\b/i.test(block),
      url: _encodeMulti([{ s: 'hstream', u: epUrl }]),
      type: 'anime',
      sourceId: SOURCE_ID
    });
  }
  return out;
}

function _hstreamHome() {
  return _get(SITES.hstream + '/', SITES.hstream + '/', null, 12000).then(function (h) {
    return _hstreamParseCards(h, null);
  });
}

function _hstreamSearch(query) {
  return _get(SITES.hstream + '/search?search=' + encodeURIComponent(query), SITES.hstream + '/', null, 12000).then(function (h) {
    return _hstreamParseCards(h, query);
  });
}

// ---------------------------------------------------------------------------
// Public Catalog API: getHome, popular & search
// ---------------------------------------------------------------------------

function getHome(opts) {
  return _settle([
    _oppaiHome(),
    _hanimuHome(),
    _mamaHome(),
    _hstreamHome(),
    _oceanHome(),
    _hahoHome(),
    _brosHome(),
    _hvHome()
  ], 10500).then(function (res) {
    var oppai   = res[0] && res[0].ok ? res[0].value : [];
    var hanimu  = res[1] && res[1].ok ? res[1].value : [];
    var mama    = res[2] && res[2].ok ? res[2].value : [];
    var hstream = res[3] && res[3].ok ? res[3].value : [];
    var ocean   = res[4] && res[4].ok ? res[4].value : [];
    var haho    = res[5] && res[5].ok ? res[5].value : [];
    var bros    = res[6] && res[6].ok ? res[6].value : [];
    var hv      = res[7] && res[7].ok ? res[7].value : [];

    var md = _mergeData([oppai, hanimu, mama, hstream, ocean, haho, bros, hv]);
    var merged = _toItems(md, null);

    var sections = [];
    if (merged.length)  sections.push({ title: 'Latest Releases (All 8)', items: merged.slice(0, 30) });
    if (oppai.length)   sections.push({ title: 'Oppai.stream (4K / 1080p)', items: _upgradeListWithMerged(oppai, md.byKey).slice(0, 24) });
    if (hanimu.length)  sections.push({ title: 'Hanimu.tv (1080p HLS)', items: _upgradeListWithMerged(hanimu, md.byKey).slice(0, 24) });
    if (mama.length)    sections.push({ title: 'Hentaimama (1080p)', items: _upgradeListWithMerged(mama, md.byKey).slice(0, 24) });
    if (hstream.length) sections.push({ title: 'HStream.moe (4K AV1)', items: _upgradeListWithMerged(hstream, md.byKey).slice(0, 24) });
    if (ocean.length)   sections.push({ title: 'HentaiOcean (AV1)', items: _upgradeListWithMerged(ocean, md.byKey).slice(0, 24) });
    if (haho.length)    sections.push({ title: 'Haho.moe', items: _upgradeListWithMerged(haho, md.byKey).slice(0, 24) });
    if (bros.length)    sections.push({ title: 'HentaiBros', items: _upgradeListWithMerged(bros, md.byKey).slice(0, 24) });
    if (hv.length)      sections.push({ title: 'Hentaverse (2D & 3D)', items: _upgradeListWithMerged(hv, md.byKey).slice(0, 24) });
    return sections;
  });
}

function popular(opts) {
  return getHome(opts).then(function (secs) {
    return secs && secs[0] ? secs[0].items : [];
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return popular(opts);
  return _settle([
    _oppaiSearch(q),
    _hanimuSearch(q),
    _mamaSearch(q),
    _hstreamSearch(q),
    _oceanSearch(q),
    _hahoSearch(q),
    _brosSearch(q),
    _hvSearch(q)
  ], 10500).then(function (res) {
    var lists = [];
    for (var i = 0; i < res.length; i++) {
      if (res[i] && res[i].ok && res[i].value && res[i].value.length) lists.push(res[i].value);
    }
    return _toItems(_mergeData(lists), q);
  });
}

// ---------------------------------------------------------------------------
// Per-site Detail & Episode Resolvers
// ---------------------------------------------------------------------------

function _metaTag(html, prop) {
  var re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([^"\']*)["\']', 'i');
  var m = html.match(re);
  if (m) return _decodeEntities(m[1]);
  re = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + prop + '["\']', 'i');
  m = html.match(re);
  return m ? _decodeEntities(m[1]) : null;
}

function _oppaiDetail(url) {
  var sUrl = url.indexOf('/watch/') !== -1 ? _oppaiSeriesFromWatch(url) : url;
  return _get(sUrl, SITES.oppai + '/', null, 10000).then(function (html) {
    var title = _cleanTitle(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    var desc = _metaTag(html, 'og:description');
    var eps = [];
    var seen = {};
    var re = /<a[^>]+href="(https:\/\/oppai\.stream\/watch\/[^"]+)"[^>]*>/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var epUrl = m[1].replace(/\/from\/[^/?#]+$/, '');
      if (seen[epUrl]) continue;
      seen[epUrl] = 1;
      var epidM = m[0].match(/epid="(\d+)"/i);
      var num = epidM ? parseFloat(epidM[1]) : _epNumFromText(decodeURIComponent(epUrl), eps.length + 1);
      eps.push({ id: 'oppai-' + num, title: 'Episode ' + num, number: num, url: epUrl });
    }
    if (!eps.length && url.indexOf('/watch/') !== -1) {
      var n = _epNumFromText(decodeURIComponent(url), 1);
      eps.push({ id: 'oppai-' + n, title: 'Episode ' + n, number: n, url: url.replace(/\/from\/[^/?#]+$/, '') });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var genres = [], studios = [], gSeen = {};
    var tgBlockM = html.match(/<div class="wrap-genres[\s\S]*?<\/div>\s*<\/div>/i) || html.match(/<div class="wrap-genres[\s\S]{0,4000}/i);
    if (tgBlockM) {
      var stM = tgBlockM[0].match(/\/studio\/[^"]+">[\s\S]*?<p[^>]*>([^<]+)<\/p>/i);
      if (stM) studios.push(_htmlText(stM[1]));
      var grRe = /\/category\/([^"?#]+)[^>]*>[\s\S]*?<p[^>]*>([^<]+)<\/p>/gi;
      var gm;
      while ((gm = grRe.exec(tgBlockM[0])) !== null) {
        var gName = _htmlText(gm[2]);
        if (gName && !gSeen[gName.toLowerCase()]) { gSeen[gName.toLowerCase()] = 1; genres.push(gName); }
      }
    }
    var isUnc = !!_oppaiUncMap[_normKey(title)]
      || _hasUncensoredGenre(genres)
      || /\buncensored\b/i.test(title)
      || /\/category\/uncensored\b/i.test(html)
      || !!(desc && /\buncensored\b/i.test(desc.split('.')[0]));
    if (isUnc && !gSeen['uncensored']) genres.unshift('Uncensored');
    return { title: title, cover: cover, description: desc, genres: genres, studios: studios, uncensored: isUnc, episodes: eps };
  });
}

function _hvDetail(url) {
  var isVideo = url.indexOf('/video/') !== -1;
  var slug = url.split('/').pop().split('?')[0];
  if (isVideo) {
    return _get(HV_API + '/videos/' + encodeURIComponent(slug), SITES.hentaverse + '/', { Origin: SITES.hentaverse }, 10000).then(function (body) {
      var v = (JSON.parse(body || '{}').data) || {};
      var seriesSlug = (v.series && v.series.slug) || '';
      if (seriesSlug) return _hvDetail(SITES.hentaverse + '/hentai/' + seriesSlug);
      var n = v.episode || _epNumFromText(slug, 1);
      return {
        title: _seriesTitleFromEp(v.title || slug),
        cover: v.thumbnail ? HV_CDN + v.thumbnail : null,
        description: v.description || null,
        genres: [],
        studios: [],
        episodes: [{ id: 'hv-' + n, title: v.title || ('Episode ' + n), number: n, url: SITES.hentaverse + '/video/' + slug }]
      };
    });
  }
  return _get(HV_API + '/series/' + encodeURIComponent(slug), SITES.hentaverse + '/', { Origin: SITES.hentaverse }, 10000).then(function (body) {
    var d = (JSON.parse(body || '{}').data) || {};
    var vids = d.videos || [];
    var eps = [];
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      var num = v.episode || (i + 1);
      eps.push({
        id: 'hv-' + num,
        title: v.title || ('Episode ' + num),
        number: num,
        url: SITES.hentaverse + '/video/' + v.slug,
        date: v.createdAt ? String(v.createdAt).slice(0, 10) : null,
        thumbnail: v.thumbnail ? HV_CDN + v.thumbnail : null
      });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var genres = [];
    var cats = d.categories || [];
    for (var c = 0; c < cats.length; c++) if (cats[c] && cats[c].name) genres.push(cats[c].name);
    var studios = [];
    var st = d.studios || [];
    for (var s = 0; s < st.length; s++) if (st[s] && st[s].name) studios.push(st[s].name);
    return {
      title: d.name || slug,
      cover: d.image ? HV_CDN + d.image : null,
      description: d.description || null,
      genres: genres,
      studios: studios,
      uncensored: _hasUncensoredGenre(genres) || /\buncensored\b/i.test(d.name || ''),
      episodes: eps
    };
  });
}

function _oceanDetail(url) {
  return _get(url, SITES.ocean + '/', null, 10000).then(function (html) {
    var title = _seriesTitleFromEp(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    var desc = _metaTag(html, 'og:description');
    var eps = [];
    var seen = {};
    var slugBase = (url.split('/watch/')[1] || '').replace(/-\d+$/, '');
    var re = /href="((?:https:\/\/hentaiocean\.com)?\/watch\/[^"]+)"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var eu = absUrl(m[1], SITES.ocean);
      var epSlug = eu.split('/watch/')[1] || '';
      if (slugBase && epSlug.replace(/-\d+$/, '') !== slugBase) continue;
      if (seen[eu]) continue;
      seen[eu] = 1;
      var num = _epNumFromText(epSlug, eps.length + 1);
      eps.push({ id: 'ocean-' + num, title: 'Episode ' + num, number: num, url: eu });
    }
    if (!eps.length) {
      var n = _epNumFromText(url, 1);
      eps.push({ id: 'ocean-' + n, title: 'Episode ' + n, number: n, url: url });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var genres = [], gSeen = {};
    var gm, gRe = /"genre"\s*:\s*"([^"]+)"/gi;
    while ((gm = gRe.exec(html)) !== null) {
      var gn = _cleanTitle(gm[1]);
      if (gn && !gSeen[gn.toLowerCase()]) { gSeen[gn.toLowerCase()] = 1; genres.push(gn); }
    }
    return { title: title, cover: cover, description: desc, genres: genres, studios: [], uncensored: _hasUncensoredGenre(genres) || /\buncensored\b/i.test(title), episodes: eps };
  });
}

function _hahoDetail(url) {
  var baseSeries = url.replace(/\/\d+\/?$/, '');
  return _get(baseSeries, SITES.haho + '/', null, 15000).then(function (html) {
    var h1M = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var title = h1M ? _cleanTitle(h1M[1]) : _cleanTitle(_metaTag(html, 'og:title') || '');
    var coverM = html.match(/<img[^>]+class="[^"]*cover-image[^"]*"[^>]+src="([^"]+)"/i);
    var cover = coverM ? absUrl(coverM[1], SITES.haho) : _metaTag(html, 'og:image');
    var descM = html.match(/<div[^>]+class="[^"]*card-body[^"]*"[^>]*>\s*<p>([\s\S]*?)<\/p>/i);
    var desc = descM ? _htmlText(descM[1]) : _metaTag(html, 'og:description');
    var eps = [];
    var seen = {};
    var re = /href="(https:\/\/haho\.moe\/anime\/[a-z0-9]+\/(\d+))"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      var num = parseFloat(m[2]);
      eps.push({ id: 'haho-' + num, title: 'Episode ' + num, number: num, url: m[1] });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var genres = [], gSeen = {};
    var gm, gRe = /href="https:\/\/haho\.moe\/(?:genre|tag)\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((gm = gRe.exec(html)) !== null) {
      var gn = _htmlText(gm[1]);
      if (gn && !gSeen[gn.toLowerCase()]) { gSeen[gn.toLowerCase()] = 1; genres.push(gn); }
    }
    var censM = html.match(/href="https:\/\/haho\.moe\/censorship\/([^"/?#]+)"/i);
    var isUnc = (censM && /uncensored/i.test(censM[1])) || _hasUncensoredGenre(genres) || /\buncensored\b/i.test(title);
    if (isUnc && !gSeen['uncensored']) genres.unshift('Uncensored');
    return { title: title, cover: cover, description: desc, genres: genres, studios: [], uncensored: isUnc, episodes: eps };
  });
}

function _brosDetail(url) {
  return _get(url, SITES.bros + '/', null, 10000).then(function (html) {
    var title = _seriesTitleFromEp(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    var desc = _metaTag(html, 'og:description');
    var n = _epNumFromText(url.replace(/\/$/, ''), 1);
    var eps = [{ id: 'bros-' + n, title: 'Episode ' + n, number: n, url: url }];
    var baseSlug = _normKey(title);
    var re = /href="(https:\/\/hentaibros\.net\/[a-z0-9-]+-episode-(\d+)\/?)"/gi;
    var seen = {};
    seen[url] = 1;
    var m;
    while ((m = re.exec(html)) !== null) {
      if (seen[m[1]]) continue;
      if (baseSlug && m[1].indexOf(baseSlug.slice(0, 12)) === -1) continue;
      seen[m[1]] = 1;
      var num = parseFloat(m[2]);
      eps.push({ id: 'bros-' + num, title: 'Episode ' + num, number: num, url: m[1] });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var mainHtml = html.split('<aside')[0] || html;
    var genres = [], gSeen = {};
    var gm, gRe = /href="https:\/\/hentaibros\.net\/(?:genres|tag)\/[^"]+"[^>]*>([^<]+)<\/a>/gi;
    var artSlice = mainHtml.indexOf('<article') !== -1 ? mainHtml.slice(mainHtml.indexOf('<article')) : mainHtml;
    while ((gm = gRe.exec(artSlice)) !== null) {
      var gn = _htmlText(gm[1]);
      if (gn && !gSeen[gn.toLowerCase()]) { gSeen[gn.toLowerCase()] = 1; genres.push(gn); }
    }
    var isUnc = /\btag-uncensored\b/i.test(artSlice) || _hasUncensoredGenre(genres) || /\buncensored\b/i.test(title);
    return { title: title, cover: cover, description: desc, genres: genres, studios: [], uncensored: isUnc, episodes: eps };
  });
}

function _mamaDetail(url) {
  return _get(url, SITES.mama + '/', null, 10000).then(function (html) {
    var title = _seriesTitleFromEp(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    var desc = _metaTag(html, 'og:description');
    var eps = [];
    var seen = {};
    if (url.indexOf('/episodes/') !== -1) {
      var n = _epNumFromText(url.replace(/\/$/, ''), 1);
      eps.push({ id: 'mama-' + n, title: 'Episode ' + n, number: n, url: url });
      seen[url] = 1;
    }
    var re = /href="(https:\/\/hentaimama\.io\/episodes\/[^"]+)"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var eu = m[1];
      if (seen[eu]) continue;
      seen[eu] = 1;
      var num = _epNumFromText(eu.replace(/\/$/, ''), eps.length + 1);
      eps.push({ id: 'mama-' + num, title: 'Episode ' + num, number: num, url: eu });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var genres = [], gSeen = {};
    var gm, gRe = /href="https:\/\/hentaimama\.io\/genre\/[^"]+"\s+rel="tag"[^>]*>([^<]+)<\/a>/gi;
    while ((gm = gRe.exec(html)) !== null) {
      var gn = _htmlText(gm[1]);
      if (gn && !gSeen[gn.toLowerCase()]) { gSeen[gn.toLowerCase()] = 1; genres.push(gn); }
    }
    return { title: title, cover: cover, description: desc, genres: genres, studios: [], uncensored: _hasUncensoredGenre(genres) || /\buncensored\b/i.test(title), episodes: eps };
  });
}

function _hanimuDetail(url) {
  var sUrl = url.indexOf('/hentai/') !== -1
    ? SITES.hanimu + '/series/' + url.split('/hentai/')[1].replace(/-\d+$/, '')
    : url;
  return _get(sUrl, SITES.hanimu + '/', null, 10000).then(function (html) {
    var title = _cleanTitle(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    if (cover) cover = cover.replace('/media/still.jpg', '/media/cover.jpg');
    var desc = _metaTag(html, 'og:description');
    var eps = [];
    var seen = {};
    var re = /href="(\/hentai\/([^"]+))"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var eu = SITES.hanimu + m[1];
      if (seen[eu]) continue;
      seen[eu] = 1;
      var num = _epNumFromText(m[2], eps.length + 1);
      eps.push({ id: 'hanimu-' + num, title: 'Episode ' + num, number: num, url: eu });
    }
    if (!eps.length && url.indexOf('/hentai/') !== -1) {
      var n = _epNumFromText(url, 1);
      eps.push({ id: 'hanimu-' + n, title: 'Episode ' + n, number: n, url: url });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var sSlug = sUrl.split('/series/')[1] ? sUrl.split('/series/')[1].split('?')[0] : '';
    var isUnc = (sSlug && !!_hanimuUncensoredMap[sSlug]) || /\buncensored\b/i.test(title);
    return { title: title, cover: cover, description: desc, genres: isUnc ? ['Uncensored'] : [], studios: [], uncensored: isUnc, episodes: eps };
  });
}

function _hstreamDetail(url) {
  return _get(url, SITES.hstream + '/', null, 12000).then(function (html) {
    var title = _seriesTitleFromEp(_metaTag(html, 'og:title') || '');
    var cover = _metaTag(html, 'og:image');
    var desc = _metaTag(html, 'og:description');
    var slugBase = (url.split('/hentai/')[1] || '').replace(/-\d+$/, '');
    var eps = [];
    var seen = {};
    var re = /href="(https:\/\/hstream\.moe\/hentai\/([^"]+))"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var epSlug = m[2];
      if (!/-\d+$/.test(epSlug)) continue;
      if (slugBase && epSlug.replace(/-\d+$/, '') !== slugBase) continue;
      var eu = m[1];
      if (seen[eu]) continue;
      seen[eu] = 1;
      var num = _epNumFromText(epSlug, eps.length + 1);
      eps.push({ id: 'hstream-' + num, title: 'Episode ' + num, number: num, url: eu });
    }
    if (!eps.length) {
      var n = _epNumFromText(url, 1);
      eps.push({ id: 'hstream-' + n, title: 'Episode ' + n, number: n, url: url });
    }
    eps.sort(function (a, b) { return a.number - b.number; });
    var mainBody = html.split('</nav>').slice(1).join('</nav>') || html;
    var isUnc = /tags%5B\d*%5D=uncensored/i.test(mainBody) || /alt="Uncensored"/i.test(mainBody) || /\buncensored\b/i.test(title);
    return { title: title, cover: cover, description: desc, genres: isUnc ? ['Uncensored'] : [], studios: [], uncensored: isUnc, episodes: eps };
  });
}

function _detailForRef(ref) {
  if (ref.s === 'oppai')      return _oppaiDetail(ref.u);
  if (ref.s === 'hentaverse') return _hvDetail(ref.u);
  if (ref.s === 'ocean')      return _oceanDetail(ref.u);
  if (ref.s === 'haho')       return _hahoDetail(ref.u);
  if (ref.s === 'bros')       return _brosDetail(ref.u);
  if (ref.s === 'mama')       return _mamaDetail(ref.u);
  if (ref.s === 'hanimu')     return _hanimuDetail(ref.u);
  if (ref.s === 'hstream')    return _hstreamDetail(ref.u);
  return Promise.resolve(null);
}

function _findMissingRefs(title, existingRefs) {
  var cleanQ = _stripUncensoredTag(title);
  var key = _normKey(cleanQ);
  if (!key) return Promise.resolve([]);
  var have = {};
  for (var i = 0; i < existingRefs.length; i++) have[existingRefs[i].s] = 1;
  var jobs = [];
  if (!have.oppai)      jobs.push(_oppaiSearch(cleanQ));
  if (!have.hanimu)     jobs.push(_hanimuSearch(cleanQ));
  if (!have.mama)       jobs.push(_mamaSearch(cleanQ));
  if (!have.hstream)    jobs.push(_hstreamSearch(cleanQ));
  if (!have.ocean)      jobs.push(_oceanSearch(cleanQ));
  if (!have.haho)       jobs.push(_hahoSearch(cleanQ));
  if (!have.bros)       jobs.push(_brosSearch(cleanQ));
  if (!have.hentaverse) jobs.push(_hvSearch(cleanQ));
  if (!jobs.length) return Promise.resolve([]);
  return _settle(jobs, 3500).then(function (res) {
    var extra = [];
    for (var j = 0; j < res.length; j++) {
      if (!res[j] || !res[j].ok || !res[j].value) continue;
      var list = res[j].value;
      for (var k = 0; k < list.length; k++) {
        if (_normKey(list[k].title) === key) {
          extra = extra.concat(_decodeMulti(list[k].url));
          break;
        }
      }
    }
    return extra;
  });
}

var _detailCache = {};
function getDetail(url) {
  var cached = _detailCache[url];
  if (cached && (Date.now() - cached.at) < 60000) return Promise.resolve(cached.val);
  var refs = _decodeMulti(url);
  if (!refs.length) return Promise.resolve(null);
  return _settle(refs.map(_detailForRef), 6500).then(function (firstRes) {
    var primaryTitle = '';
    for (var p = 0; p < firstRes.length; p++) {
      if (firstRes[p] && firstRes[p].ok && firstRes[p].value && firstRes[p].value.title) {
        primaryTitle = firstRes[p].value.title;
        break;
      }
    }
    var enrichP = (refs.length === 1 && primaryTitle)
      ? _findMissingRefs(primaryTitle, refs).then(function (extra) {
          if (!extra.length) return { refs: [], results: [] };
          return _settle(extra.map(_detailForRef), 3500).then(function (er) {
            return { refs: extra, results: er };
          });
        })
      : Promise.resolve({ refs: [], results: [] });

    return enrichP.then(function (extraPack) {
      var allRefs = refs.concat(extraPack.refs || []);
      var allResults = firstRes.concat(extraPack.results || []);

      var title = '', cover = null, description = null;
      var genres = [], studios = [], gSeen = {};
      var anyUncensored = false;
      var epMap = {};
      var epOrder = [];

      for (var i = 0; i < allResults.length; i++) {
        if (!allResults[i] || !allResults[i].ok || !allResults[i].value) continue;
        var d = allResults[i].value;
        var srcKey = allRefs[i].s;
        if (!title && d.title) title = _stripUncensoredTag(d.title);
        if (!cover && d.cover) cover = d.cover;
        if ((!description || (d.description && d.description.length > description.length)) && d.description) {
          description = d.description;
        }
        if (d.uncensored || _hasUncensoredGenre(d.genres) || /\buncensored\b/i.test(d.title || '')) {
          anyUncensored = true;
        }
        if (d.genres && d.genres.length) {
          for (var gi = 0; gi < d.genres.length; gi++) {
            var gn = String(d.genres[gi] || '').trim();
            if (gn && !gSeen[gn.toLowerCase()]) { gSeen[gn.toLowerCase()] = 1; genres.push(gn); }
          }
        }
        if (!studios.length && d.studios && d.studios.length) studios = d.studios;
        var eps = d.episodes || [];
        for (var j = 0; j < eps.length; j++) {
          var ep = eps[j];
          var numKey = String(ep.number);
          if (!epMap[numKey]) {
            epMap[numKey] = {
              id: 'ep-' + numKey,
              title: ep.title || ('Episode ' + numKey),
              number: ep.number,
              date: ep.date || null,
              thumbnail: ep.thumbnail || null,
              refs: [{ s: srcKey, u: ep.url }]
            };
            epOrder.push(ep.number);
          } else {
            if (!epMap[numKey].thumbnail && ep.thumbnail) epMap[numKey].thumbnail = ep.thumbnail;
            if (!epMap[numKey].date && ep.date) epMap[numKey].date = ep.date;
            var exists = false;
            for (var x = 0; x < epMap[numKey].refs.length; x++) {
              if (epMap[numKey].refs[x].s === srcKey && epMap[numKey].refs[x].u === ep.url) { exists = true; break; }
            }
            if (!exists) epMap[numKey].refs.push({ s: srcKey, u: ep.url });
          }
        }
      }

      epOrder.sort(function (a, b) { return a - b; });
      var mergedEps = [];
      for (var k = 0; k < epOrder.length; k++) {
        var rec = epMap[String(epOrder[k])];
        mergedEps.push({
          id: rec.id,
          title: rec.title,
          number: rec.number,
          url: _encodeMulti(rec.refs),
          date: rec.date,
          thumbnail: rec.thumbnail
        });
      }

      if (anyUncensored && !gSeen['uncensored']) genres.unshift('Uncensored');
      var finalDetail = {
        id: _normKey(title) || 'hpack-item',
        title: _tagTitle(title || 'Unknown Title', anyUncensored),
        url: _encodeMulti(allRefs),
        cover: cover,
        description: description,
        status: 'unknown',
        genres: genres,
        studios: studios,
        type: 'anime',
        sourceId: SOURCE_ID,
        episodes: mergedEps
      };
      _detailCache[url] = { at: Date.now(), val: finalDetail };
      _detailCache[finalDetail.url] = { at: Date.now(), val: finalDetail };
      return finalDetail;
    });
  });
}

function getEpisodes(seriesUrl) {
  return getDetail(seriesUrl).then(function (d) { return d ? d.episodes : []; });
}

// ---------------------------------------------------------------------------
// Per-site Video Extractors (Tier 1-3: 8 Sites)
// ---------------------------------------------------------------------------

function _oppaiVideo(epUrl) {
  return _get(epUrl, SITES.oppai + '/', null, 10000).then(function (html) {
    var folderM = html.match(/var\s+folder\s*=\s*"([^"]+)"/);
    var baseM   = html.match(/var\s+storageBase\s*=\s*"([^"]+)"/);
    var epM     = html.match(/var\s+ep\s*=\s*"([^"]+)"/);
    var layM    = html.match(/var\s+layout\s*=\s*(\d+)/);
    var resVarM = html.match(/var\s+res\s*=\s*"([^"]+)"/);
    var resM    = html.match(/var\s+resList\s*=\s*(\[[^\]]+\])/);
    if (!folderM || !epM) return [];
    var folder = folderM[1].replace(/\\\//g, '/');
    var base = (baseM ? baseM[1].replace(/\\\//g, '/') : 'https://s1.myspacecat.pictures').replace(/\/$/, '');
    var epNum = parseInt(epM[1], 10);
    var padEp = (epNum < 10 ? '0' : '') + epNum;
    var layout = layM ? parseInt(layM[1], 10) : 2;
    var resList = ['4k', '1080', '720'];
    if (resM) { try { resList = JSON.parse(resM[1]); } catch (e) {} }

    var encodedFolder = folder.split('/').map(encodeURIComponent).join('/');
    var epBase = base + '/' + encodedFolder;
    var hdrs = { Referer: SITES.oppai + '/', Origin: SITES.oppai, 'User-Agent': UA };
    var htmlSubs = _parseHtmlTracks(html, SITES.oppai);

    if (layout !== 2) {
      var ext = (resVarM && /-2\b/.test(resVarM[1])) ? 'webm' : 'mp4';
      var dashUrl = epBase + '/dash/manifest.mpd';
      var directUrl = epBase + '/ep.' + ext;
      return Promise.all([
        _headOk(directUrl, SITES.oppai + '/'),
        _headOk(dashUrl, SITES.oppai + '/')
      ]).then(function (okArr) {
        var out = [];
        if (okArr[0]) {
          out.push({
            url: directUrl,
            quality: '4K',
            label: 'Oppai · ' + ext.toUpperCase(),
            container: ext === 'mp4' ? 'mp4' : 'unknown',
            headers: hdrs,
            kind: 'sub',
            audioLang: 'ja',
            subtitles: htmlSubs
          });
        }
        if (okArr[1]) {
          out.push({
            url: dashUrl,
            quality: '4K',
            label: 'Oppai · DASH',
            container: 'unknown',
            headers: hdrs,
            kind: 'sub',
            audioLang: 'ja',
            subtitles: htmlSubs
          });
        }
        return out;
      });
    }

    var assUrl = epBase + '/en_' + padEp + '.ass';
    var candidates = [];
    for (var i = 0; i < resList.length; i++) {
      var r = String(resList[i]).toLowerCase();
      var rf = (r === '4k') ? '4K' : (r + 'p');
      var qLabel = (r === '4k') ? '2160p' : (r + 'p');
      if (r !== '4k') {
        candidates.push({
          url: epBase + '/' + rf + '/dash' + padEp + '/master.m3u8',
          quality: qLabel,
          label: 'Oppai · ' + qLabel + ' HLS',
          container: 'hls'
        });
      }
      if (r === '4k' || r === '1080') {
        candidates.push({
          url: epBase + '/' + rf + '/dash' + padEp + '/manifest.mpd',
          quality: qLabel,
          label: 'Oppai · ' + (r === '4k' ? '4K' : qLabel) + ' DASH',
          container: 'unknown'
        });
      }
    }

    var headJobs = candidates.map(function (c) { return _headOk(c.url, SITES.oppai + '/'); });
    headJobs.push(_headOk(assUrl, SITES.oppai + '/'));

    return Promise.all(headJobs).then(function (oks) {
      var assOk = oks[oks.length - 1];
      var subs = assOk
        ? [{ url: assUrl, lang: 'en', label: 'English', format: 'ass', 'default': true }].concat(htmlSubs)
        : htmlSubs;
      var out = [];
      for (var k = 0; k < candidates.length; k++) {
        if (!oks[k]) continue;
        var c = candidates[k];
        out.push({
          url: c.url,
          quality: c.quality,
          label: c.label,
          container: c.container,
          headers: hdrs,
          kind: 'sub',
          audioLang: 'ja',
          subtitles: subs
        });
      }
      return out;
    });
  });
}

function _hvVideo(epUrl) {
  var slug = epUrl.split('/').pop().split('?')[0];
  return _get(HV_API + '/videos/' + encodeURIComponent(slug), SITES.hentaverse + '/', { Origin: SITES.hentaverse }, 10000).then(function (body) {
    var v = (JSON.parse(body || '{}').data) || {};
    var subs = [];
    var rawSubs = v.subtitles || [];
    for (var i = 0; i < rawSubs.length; i++) {
      var sb = rawSubs[i];
      if (!sb || !sb.filePath || sb.isDeleted) continue;
      subs.push({
        url: HV_CDN + sb.filePath,
        lang: sb.language || 'en',
        label: String(sb.language || 'en').toUpperCase(),
        format: 'vtt',
        'default': sb.language === 'en'
      });
    }
    var out = [];
    var mp4 = v.mp4Path ? (HV_CDN + v.mp4Path) : null;
    if (mp4) {
      var q = v.quality === 'FHD' ? '1080p' : (v.quality === 'HD' ? '720p' : '1080p');
      out.push({
        url: mp4,
        quality: q,
        label: 'Hentaverse · ' + q,
        container: 'mp4',
        headers: { Referer: SITES.hentaverse + '/', 'User-Agent': UA },
        kind: 'sub',
        audioLang: 'ja',
        subtitles: subs
      });
    }
    return out;
  });
}

function _oceanVideo(epUrl) {
  var embedUrl = epUrl.replace(/\/watch\//i, '/embed/');
  return _get(embedUrl, SITES.ocean + '/', null, 10000).then(function (html) {
    var out = [];
    var seen = {};
    var re = /mirrorurl"\s*:\s*"([^"]+)"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var mir = m[1].replace(/\\\//g, '/');
      var playM = mir.match(/https:\/\/(w\d+)\.hentaiocean\.com\/play\?vid=([^&"]+)/i);
      if (playM) {
        var host = playM[1];
        var vid = decodeURIComponent(playM[2]);
        var direct = 'https://' + host + '.hentaiocean.com/video/' + encodeURIComponent(vid);
        if (!seen[direct]) {
          seen[direct] = 1;
          out.push({
            url: direct,
            quality: '720p',
            label: 'HentaiOcean · 720p AV1',
            container: 'mp4',
            headers: { Referer: 'https://' + host + '.hentaiocean.com/', 'User-Agent': UA },
            kind: 'sub',
            audioLang: 'ja',
            subtitles: []
          });
        }
      }
    }
    return out;
  });
}

function _hahoVideo(epUrl) {
  return _get(epUrl, SITES.haho + '/', null, 15000).then(function (html) {
    var embM = html.match(/<iframe[^>]+src="([^"]*\/embed\?[^"]+)"/i);
    if (!embM) return [];
    var embUrl = absUrl(_decodeEntities(embM[1]), SITES.haho);
    return _get(embUrl, epUrl, null, 12000).then(function (eHtml) {
      var subs = _parseHtmlTracks(eHtml, SITES.haho);
      var out = [];
      var re = /<source[^>]+>/gi;
      var m;
      while ((m = re.exec(eHtml)) !== null) {
        var tag = m[0];
        var srcM = tag.match(/src="([^"]+)"/i);
        if (!srcM) continue;
        var sUrl = _decodeEntities(srcM[1]);
        if (sUrl.indexOf('/watch/') !== -1) continue;
        var qM = tag.match(/title="([^"]+)"/i);
        var q = qM ? qM[1] : '720p';
        out.push({
          url: sUrl,
          quality: q,
          label: 'Haho · ' + q,
          container: 'mp4',
          headers: { Referer: SITES.haho + '/', 'User-Agent': UA },
          kind: 'sub',
          audioLang: 'ja',
          subtitles: subs
        });
      }
      out.sort(function (a, b) { return parseInt(b.quality, 10) - parseInt(a.quality, 10); });
      return out;
    });
  });
}

function _brosVideo(epUrl) {
  return _get(epUrl, SITES.bros + '/', null, 10000).then(function (html) {
    var itemM = html.match(/data-item="([^"]+)"/i);
    if (!itemM) return [];
    var parsed;
    try { parsed = JSON.parse(_decodeEntities(itemM[1])); } catch (e) { return []; }
    var srcs = (parsed && parsed.sources) || [];
    var out = [];
    for (var i = 0; i < srcs.length; i++) {
      var s = srcs[i];
      if (!s || !s.src) continue;
      var raw = String(s.src).replace(/\\\//g, '/').replace(/ /g, '%20');
      out.push({
        url: raw,
        quality: '720p',
        label: 'HentaiBros · 720p',
        container: /\.m3u8/i.test(raw) ? 'hls' : 'mp4',
        headers: { Referer: SITES.bros + '/', 'User-Agent': UA },
        kind: 'sub',
        audioLang: 'ja',
        subtitles: []
      });
    }
    return out;
  });
}

function _mamaVideo(epUrl) {
  return _get(epUrl, SITES.mama + '/', null, 10000).then(function (html) {
    var pidM = html.match(/name="idpost"\s+value="(\d+)"/i)
            || html.match(/action:\s*'get_player_contents',\s*a:\s*'(\d+)'/i)
            || html.match(/data-post="(\d+)"/i);
    if (!pidM) return [];
    return fetch(SITES.mama + '/wp-admin/admin-ajax.php', {
      method: 'POST',
      headers: _headers(epUrl, {
        Origin: SITES.mama,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      }),
      body: 'action=get_player_contents&a=' + encodeURIComponent(pidM[1]) + '&i=5',
      timeoutMs: 10000
    }).then(function (r) {
      if (!r || !r.ok) return [];
      var arr;
      try { arr = JSON.parse(r.body || '[]'); } catch (e) { return []; }
      var embedUrls = [];
      for (var i = 0; i < arr.length; i++) {
        if (!arr[i]) continue;
        var srcM = String(arr[i]).match(/src=["']([^"']+)["']/i);
        if (srcM) embedUrls.push(_decodeEntities(srcM[1]));
      }
      if (!embedUrls.length) return [];
      return _settle(embedUrls.map(function (eu) {
        return _get(eu, epUrl, null, 10000).then(function (eHtml) {
          var clean = eHtml.replace(/\\\//g, '/');
          var subs = _parseHtmlTracks(clean, SITES.mama);
          var capRe = /\{\s*"?file"?\s*:\s*"(https?:\/\/[^"]+\.(?:vtt|ass|srt)[^"]*)"\s*,\s*"?label"?\s*:\s*"([^"]+)"[^}]*"?kind"?\s*:\s*"(?:captions|subtitles)"/gi;
          var cm;
          while ((cm = capRe.exec(clean)) !== null) {
            subs.push({
              url: cm[1],
              lang: 'en',
              label: cm[2],
              format: /\.ass/i.test(cm[1]) ? 'ass' : 'vtt',
              'default': subs.length === 0
            });
          }
          var out = [];
          var seen = {};
          var re = /\{\s*"file"\s*:\s*"(https?:\/\/[^"]+\.(?:mp4|m3u8)[^"]*)"\s*,\s*"label"\s*:\s*"([^"]+)"/gi;
          var m;
          while ((m = re.exec(clean)) !== null) {
            if (seen[m[1]]) continue;
            seen[m[1]] = 1;
            var isHls = /\.m3u8/i.test(m[1]);
            out.push({
              url: m[1],
              quality: m[2],
              label: 'Hentaimama · ' + m[2],
              container: isHls ? 'hls' : 'mp4',
              headers: { Referer: SITES.mama + '/', Origin: SITES.mama, 'User-Agent': UA },
              kind: 'sub',
              audioLang: 'ja',
              subtitles: subs
            });
          }
          if (!out.length) {
            var fb = clean.match(/https?:\/\/gdvid\.info\/[^\s"'<>\\]+\.(?:mp4|m3u8)[^\s"'<>\\]*/i);
            if (fb) {
              out.push({
                url: fb[0],
                quality: '1080p',
                label: 'Hentaimama · 1080p',
                container: /\.m3u8/i.test(fb[0]) ? 'hls' : 'mp4',
                headers: { Referer: SITES.mama + '/', Origin: SITES.mama, 'User-Agent': UA },
                kind: 'sub',
                audioLang: 'ja',
                subtitles: subs
              });
            }
          }
          return out;
        });
      }), 8000).then(function (res) {
        var all = [];
        for (var k = 0; k < res.length; k++) {
          if (res[k] && res[k].ok && Array.isArray(res[k].value)) all = all.concat(res[k].value);
        }
        return all;
      });
    });
  });
}

function _hanimuVideo(epUrl) {
  return _get(epUrl, SITES.hanimu + '/', null, 10000).then(function (html) {
    var img = _metaTag(html, 'og:image') || '';
    var m = img.match(/https:\/\/hanimu\.tv\/stream\/([^/]+)\//i);
    var streamId = m ? m[1] : null;
    if (!streamId) {
      var m2 = html.match(/\/stream\/([a-z0-9-]+)\//i);
      if (m2) streamId = m2[1];
    }
    if (!streamId) return [];
    return [{
      url: SITES.hanimu + '/stream/' + streamId + '/master.m3u8',
      quality: '1080p',
      label: 'Hanimu · 1080p HLS',
      container: 'hls',
      headers: { Referer: SITES.hanimu + '/', Origin: SITES.hanimu, 'User-Agent': UA },
      kind: 'sub',
      audioLang: 'ja',
      subtitles: []
    }];
  });
}

function _parseHstreamCookies(setCookieStr) {
  var cookies = [];
  var xsrf = '';
  var s = String(setCookieStr || '');
  var re = /(?:^|,\s*|;\s*)(XSRF-TOKEN|hstream_session)=([^;\s,]+)/g;
  var m;
  var seen = {};
  while ((m = re.exec(s)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    cookies.push(m[1] + '=' + m[2]);
    if (m[1] === 'XSRF-TOKEN') {
      try { xsrf = decodeURIComponent(m[2]); } catch (e) { xsrf = m[2]; }
    }
  }
  return { cookie: cookies.join('; '), xsrf: xsrf };
}

function _hstreamVideo(epUrl) {
  return _getFull(epUrl, SITES.hstream + '/', null, 14000).then(function (r) {
    var html = r.body || '';
    var eidM = html.match(/id="e_id"[^>]+value="(\d+)"/i) || html.match(/value="(\d+)"[^>]+id="e_id"/i);
    if (!eidM) return [];
    var ck = _parseHstreamCookies(r.headers && (r.headers['set-cookie'] || r.headers['Set-Cookie']));
    var hdrs = _headers(epUrl, {
      Origin: SITES.hstream,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    });
    if (ck.cookie) hdrs['Cookie'] = ck.cookie;
    if (ck.xsrf)   hdrs['X-XSRF-TOKEN'] = ck.xsrf;
    var csrfM = html.match(/<meta name="csrf-token" content="([^"]+)"/i);
    if (csrfM) hdrs['X-CSRF-TOKEN'] = csrfM[1];

    return fetch(SITES.hstream + '/player/api', {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ episode_id: eidM[1] }),
      timeoutMs: 12000
    }).then(function (apiRes) {
      if (!apiRes || !apiRes.ok) return [];
      var d;
      try { d = JSON.parse(apiRes.body || '{}'); } catch (e) { return []; }
      var domains = d.stream_domains || [];
      var su = d.stream_url;
      if (!domains.length || !su) return [];
      var dom = String(domains[0]).replace(/\/$/, '');
      var base = dom + '/' + su;
      var playHdrs = { Referer: SITES.hstream + '/', Origin: SITES.hstream, 'User-Agent': UA };
      var subs = [
        { url: base + '/eng.ass', lang: 'en', label: 'English', format: 'ass', 'default': true }
      ];
      if (d.extra_subtitles && typeof d.extra_subtitles === 'object') {
        for (var lang in d.extra_subtitles) {
          if (!Object.prototype.hasOwnProperty.call(d.extra_subtitles, lang)) continue;
          subs.push({
            url: base + '/autotrans/' + lang + '.ass',
            lang: lang,
            label: String(d.extra_subtitles[lang]) + ' (Auto)',
            format: 'ass',
            'default': false
          });
        }
      }
      return [
        {
          url: base + '/2160/manifest.mpd',
          quality: '2160p',
          label: 'HStream · 4K AV1 DASH',
          container: 'unknown',
          headers: playHdrs,
          kind: 'sub',
          audioLang: 'ja',
          subtitles: subs
        },
        {
          url: base + '/1080/manifest.mpd',
          quality: '1080p',
          label: 'HStream · 1080p AV1 DASH',
          container: 'unknown',
          headers: playHdrs,
          kind: 'sub',
          audioLang: 'ja',
          subtitles: subs
        },
        {
          url: base + '/x264.720p.mp4',
          quality: '720p',
          label: 'HStream · 720p MP4',
          container: 'mp4',
          headers: playHdrs,
          kind: 'sub',
          audioLang: 'ja',
          subtitles: subs
        }
      ];
    });
  });
}

function _videoForRef(ref) {
  if (ref.s === 'oppai')      return _oppaiVideo(ref.u);
  if (ref.s === 'hentaverse') return _hvVideo(ref.u);
  if (ref.s === 'ocean')      return _oceanVideo(ref.u);
  if (ref.s === 'haho')       return _hahoVideo(ref.u);
  if (ref.s === 'bros')       return _brosVideo(ref.u);
  if (ref.s === 'mama')       return _mamaVideo(ref.u);
  if (ref.s === 'hanimu')     return _hanimuVideo(ref.u);
  if (ref.s === 'hstream')    return _hstreamVideo(ref.u);
  return Promise.resolve([]);
}

function getVideoSources(episodeUrl) {
  var refs = _decodeMulti(episodeUrl);
  if (!refs.length) return Promise.reject(new Error('H-Pack: unrecognized episode URL'));
  return _settle(refs.map(_videoForRef), 20000).then(function (res) {
    var all = [];
    for (var i = 0; i < res.length; i++) {
      if (res[i] && res[i].ok && Array.isArray(res[i].value)) {
        all = all.concat(res[i].value);
      }
    }
    if (!all.length) throw new Error('H-Pack: no playable streams found');
    return all;
  });
}

// ---------------------------------------------------------------------------
// CommonJS bridge — inactive inside the Zangetsu QuickJS runtime
// ---------------------------------------------------------------------------

function getSettings() { return []; }

function getStreams(id, opts) { return getVideoSources(id, opts); }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    version: '1.2.2',
    getInfo: getInfo,
    getSettings: getSettings,
    getHome: getHome,
    popular: popular,
    search: search,
    getDetail: getDetail,
    getEpisodes: getEpisodes,
    getVideoSources: getVideoSources,
    getStreams: getStreams
  };
}
