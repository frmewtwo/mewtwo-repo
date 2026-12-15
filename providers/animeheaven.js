// AnimeHeaven — catalogue, search and episode listing over plain HTTPS, with
// native progressive MP4 playback. Episode links on a series page point at
// gate.php and carry a per-episode key in the anchor id; the site's own script
// stores that key as a `key` cookie before navigating. This provider sends
// the same cookie value (read from the page markup itself) with an ordinary
// HTTPS request — no challenge is solved and no browser is involved — and the
// gate response carries the real <source> MP4 URLs. Subtitles are hardcoded
// by the uploader, so streams are labelled sub with no subtitle tracks.
// The host frequently resets connections, so transient failures get a small
// bounded retry; stream URLs are resolved fresh on every call, never cached.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'animeheaven';
var VERSION = '1.0.0';
var SITE = 'https://animeheaven.me';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
var CACHE = {};

function getInfo() {
  return { name: 'AnimeHeaven', lang: 'en', baseUrl: SITE,
    logo: 'https://www.google.com/s2/favicons?sz=256&domain=animeheaven.me',
    type: 'anime', version: VERSION };
}
function getSettings() {
  return [
    { key: 'requestTimeoutMs', label: 'Request timeout', description: 'Maximum wait for each AnimeHeaven catalogue or player request.', type: 'enum', default: '12000', options: [{ value: '6000', label: '6 seconds' }, { value: '12000', label: '12 seconds' }, { value: '18000', label: '18 seconds' }] }
  ];
}
function _setting(key) {
  try {
    var all = typeof __settings !== 'undefined' && __settings ? __settings : {};
    var cfg = all[SOURCE_ID] || all.animeheaven || {};
    return cfg[key] == null ? null : cfg[key];
  } catch (e) { return null; }
}
function _int(value, fallback, min, max) {
  var n = parseInt(value, 10);
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function _config() {
  return { timeoutMs: _int(_setting('requestTimeoutMs'), 12000, 3000, 25000) };
}
function _cacheGet(key) {
  var entry = CACHE[key];
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.value;
}
function _cachePut(key, value, ttlMs) {
  if (!ttlMs || ttlMs <= 0) return value;
  CACHE[key] = { value: value, expiresAt: Date.now() + ttlMs };
  var keys = Object.keys(CACHE);
  while (keys.length > 120) delete CACHE[keys.shift()];
  return value;
}
function _readResponse(response) {
  var body = response && response.body;
  if (typeof body === 'string') return Promise.resolve(body);
  if (response && typeof response.text === 'function') {
    try { return Promise.resolve(response.text()); } catch (e) { /* fall through */ }
  }
  if (body && typeof body === 'object') return Promise.resolve(JSON.stringify(body));
  return Promise.resolve(String(body == null ? '' : body));
}
function _isChallenge(body) {
  var text = String(body || '').slice(0, 8192).toLowerCase();
  return text.indexOf('just a moment') >= 0 || text.indexOf('challenges.cloudflare.com') >= 0 ||
    text.indexOf('cf-challenge') >= 0 || text.indexOf('attention required') >= 0;
}
function _fetchOnce(url, headers) {
  return fetch(url, { headers: headers, timeoutMs: _config().timeoutMs }).then(function (response) {
    return _readResponse(response).then(function (body) {
      var status = Number(response && response.status || 0);
      if (status < 200 || status >= 300) {
        var error = new Error('AnimeHeaven HTTP ' + status + ' for ' + url);
        error.status = status;
        throw error;
      }
      if (_isChallenge(body)) throw new Error('AnimeHeaven: upstream presented a security challenge');
      return String(body || '');
    });
  });
}
function _get(url, referer, cookie) {
  var key = 'page:' + url + '|' + (cookie || '');
  var cached = _cacheGet(key);
  if (cached && !cookie) return Promise.resolve(cached);
  var headers = {
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': referer || SITE + '/'
  };
  if (cookie) headers['Cookie'] = cookie;
  function attempt(n) {
    return _fetchOnce(url, headers).catch(function (err) {
      var status = Number(err && err.status || 0);
      // Connection resets are this host's normal failure mode, so transient
      // network errors get several attempts. An HTTP status is a definitive
      // answer from the server and is not retried into a storm.
      var budget = status ? 1 : 5;
      if (n < budget) {
        return new Promise(function (resolve) { setTimeout(resolve, 250 * (n + 1)); })
          .then(function () { return attempt(n + 1); });
      }
      throw err;
    });
  }
  return attempt(0).then(function (body) {
    if (!cookie) _cachePut(key, body, 120000);
    return body;
  });
}
function _decode(value) {
  return String(value == null ? '' : value)
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&ndash;/g, '-').replace(/&mdash;/g, '-').replace(/\s+/g, ' ');
}
function _text(value) {
  return _decode(String(value || '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}
function _absolute(value) {
  var text = _decode(String(value || '').trim());
  if (!text) return '';
  if (text.indexOf('//') === 0) return 'https:' + text;
  if (text.charAt(0) === '/') return SITE + text;
  if (/^https:\/\//i.test(text)) return text;
  if (/^[a-z0-9_.-]+\//i.test(text) || /^image\.php/i.test(text)) return SITE + '/' + text;
  return '';
}
function _animeId(value) {
  var match = String(value || '').match(/anime\.php\?([A-Za-z0-9]+)/i) ||
    String(value || '').match(/^animeheaven:\/\/anime\/([A-Za-z0-9]+)$/i) ||
    String(value || '').match(/^([A-Za-z0-9]+)$/);
  return match ? match[1] : '';
}
function _animeUrl(id) { return SITE + '/anime.php?' + encodeURIComponent(id); }
function _result(id, title, cover, episodes) {
  if (!id || !title) return null;
  return {
    id: id, url: id, title: title, name: title,
    cover: _absolute(cover) || null, poster: _absolute(cover) || null,
    type: 'anime', sourceId: SOURCE_ID,
    episodesCount: episodes || null
  };
}
// Schedule/popular/search cards all reference anime.php?<id> with an img alt
// (and usually a following title anchor). First reference per id wins.
function _chartRows(html) {
  var out = [], seen = {};
  var re = /<a href='anime\.php\?([A-Za-z0-9]+)'>([\s\S]*?)<\/a>/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    var id = match[1];
    if (seen[id]) continue;
    var block = match[2];
    var img = block.match(/<img[^>]+src='([^']+)'[^>]*alt='([^']*)'/i) ||
      block.match(/<img[^>]+alt='([^']*)'[^>]*src='([^']+)'/i);
    var title = '', cover = '';
    if (img) {
      if (/^image\.php/i.test(img[1])) { cover = img[1]; title = img[2]; }
      else { title = img[1]; cover = img[2]; }
    }
    if (!title) {
      var tm = String(html || '').slice(re.lastIndex, re.lastIndex + 400)
        .match(new RegExp("href='anime\\.php\\?" + id + "'[^>]*>([^<]+)</a>", 'i'));
      title = tm ? _text(tm[1]) : '';
    }
    var item = _result(id, _text(title), cover, null);
    if (item) { seen[id] = 1; out.push(item); }
  }
  return out;
}
function _searchRows(html) {
  var out = [], seen = {};
  var re = /<a href='anime\.php\?([A-Za-z0-9]+)'><img[^>]+src='([^']+)'[^>]+alt='([^']*)'/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    if (seen[match[1]]) continue;
    seen[match[1]] = 1;
    var item = _result(match[1], _text(match[3]), match[2], null);
    if (item) out.push(item);
  }
  if (out.length) return out;
  return _chartRows(html);
}
function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, _int(page, 1, 1, 100));
  if (p > 1) return Promise.resolve([]);
  return _get(SITE + '/search.php?s=' + encodeURIComponent(q), SITE + '/')
    .then(_searchRows).catch(function () { return []; });
}
function popular(opts) {
  return _get(SITE + '/popular.php', SITE + '/').then(_chartRows).catch(function () { return []; });
}
function getHome(opts) {
  return _get(SITE + '/', SITE + '/').then(function (html) {
    var items = _chartRows(html);
    return items.length ? [{ title: 'Subbed Anime Schedule', items: items.slice(0, 40) }] : [];
  }).catch(function () { return []; });
}
function _episodeRows(html) {
  var out = [], seen = {};
  var re = /<a\b[^>]*\bid\s*=\s*"([0-9a-f]{16,})"[^>]*href=\s*'gate\.php'[^>]*>([\s\S]*?)<\/a>/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    var numText = (match[2].match(/watch2[^>]*>\s*(\d+)/i) || [])[1] || '';
    var number = Number(numText);
    if (!(number > 0) || seen[number]) continue;
    seen[number] = 1;
    out.push({ number: number, key: match[1] });
  }
  out.sort(function (a, b) { return a.number - b.number; });
  return out;
}
function _episode(id, number, key, title) {
  var url = 'animeheaven://episode/' + encodeURIComponent(id) + '/' + number + '/' + encodeURIComponent(key);
  return {
    id: url, url: url, number: number,
    title: title || ('Episode ' + number),
    category: 'sub', sourceId: SOURCE_ID, type: 'anime'
  };
}
function getDetail(url, opts) {
  var id = _animeId(url);
  if (!id) return Promise.reject(new Error('AnimeHeaven: missing anime id'));
  return _get(_animeUrl(id), SITE + '/').then(function (html) {
    var title = _text((html.match(/<div class='infotitle[^']*'[^>]*>([\s\S]*?)<\/div>/i) || [])[1]) ||
      _text((html.match(/property='og:title' content='([^']+)'/i) || [])[1]) || id;
    var cover = (html.match(/<img class='posterimg' src='([^']+)'/i) || [])[1] || '';
    var description = _text((html.match(/<div class='infodes[^']*'[^>]*>([\s\S]*?)<\/div>/i) || [])[1]);
    var genres = [], seenGenres = {};
    var gre = /href='tags\.php\?tag=([^']+)'[^>]*><div class='boxitem[^']*'[^>]*>([^<]+)<\/div>/gi;
    var gm;
    while ((gm = gre.exec(html)) !== null) {
      var name = _text(gm[2]);
      if (name && !seenGenres[name]) { seenGenres[name] = 1; genres.push(name); }
    }
    var year = (html.match(/Year:\s*<div class='inline[^']*'[^>]*>(\d{4})<\/div>/i) || [])[1] || '';
    var rows = _episodeRows(html);
    if (!rows.length) throw new Error('AnimeHeaven returned no episodes for this title');
    var episodes = rows.map(function (row) { return _episode(id, row.number, row.key, null); });
    var item = _result(id, title, cover, episodes.length) ||
      { id: id, url: id, title: title, type: 'anime', sourceId: SOURCE_ID };
    item.cover = _absolute(cover) || null;
    item.poster = item.cover;
    item.description = description;
    item.genres = genres;
    if (year) item.year = year;
    item.episodes = episodes;
    item.subCount = episodes.length;
    item.dubCount = 0;
    item.episodeCount = episodes.length;
    return item;
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) { return detail.episodes || []; });
}
function _parseEpisode(value) {
  var match = String(value || '').match(/^animeheaven:\/\/episode\/([^/]+)\/(\d+)\/([^/]+)$/i);
  if (!match) throw new Error('AnimeHeaven: invalid episode URL');
  var id, key;
  try { id = decodeURIComponent(match[1]); } catch (e) { id = match[1]; }
  try { key = decodeURIComponent(match[3]); } catch (e) { key = match[3]; }
  return { id: id, number: Number(match[2]), key: key };
}
function _mp4Sources(html) {
  var out = [], seen = {};
  var re = /<source\s+src='(https:[^']+\.mp4[^']*)'/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    var url = _decode(match[1]);
    if (seen[url]) continue;
    seen[url] = 1;
    out.push(url);
  }
  return out;
}
function _qualityFromDisposition(value) {
  var match = String(value || '').match(/\[(\d{3,4})p\]/i) || String(value || '').match(/(\d{3,4})p/i);
  return match ? match[1] + 'p' : 'Auto';
}
function _probeQuality(url) {
  try {
    return fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': UA, 'Referer': SITE + '/' },
      timeoutMs: 6000
    }).then(function (response) {
      var headers = (response && response.headers) || {};
      var disposition = '';
      if (typeof headers.get === 'function') disposition = headers.get('content-disposition') || '';
      else {
        var wanted = 'content-disposition';
        Object.keys(headers).forEach(function (k) {
          if (k.toLowerCase() === wanted) disposition = String(headers[k] || '');
        });
      }
      return disposition ? _qualityFromDisposition(disposition) : 'Auto';
    }).catch(function () { return 'Auto'; });
  } catch (e) { return Promise.resolve('Auto'); }
}
function getVideoSources(episodeUrl, opts) {
  var episode;
  try { episode = _parseEpisode(episodeUrl); }
  catch (e) { return Promise.resolve([]); }
  return _get(SITE + '/gate.php', _animeUrl(episode.id), 'key=' + episode.key)
    .then(function (html) {
      var sources = _mp4Sources(html);
      if (!sources.length) throw new Error('AnimeHeaven gate did not expose an MP4 source');
      var hdrs = { 'User-Agent': UA, 'Referer': SITE + '/' };
      return _probeQuality(sources[0]).then(function (quality) {
        return sources.map(function (url, i) {
          var label = quality === 'Auto' ? 'AnimeHeaven MP4' : 'AnimeHeaven ' + quality;
          return {
            url: url, quality: quality, label: label,
            type: 'mp4', container: 'mp4',
            headers: hdrs, kind: 'sub', audio: 'sub', audioLang: 'ja',
            subtitles: [], isActive: i === 0
          };
        });
      });
    })
    .catch(function (error) {
      console.warn('AnimeHeaven playback failed:', String(error && error.message || error));
      return [];
    });
}
function getStreams(id, opts) { return getVideoSources(id, opts); }
function getLinks(id, opts) { return getVideoSources(id, opts); }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    version: VERSION, getInfo: getInfo, getSettings: getSettings,
    getHome: getHome, popular: popular, search: search,
    getDetail: getDetail, getEpisodes: getEpisodes,
    getVideoSources: getVideoSources, getStreams: getStreams, getLinks: getLinks,
    _chartRows: _chartRows, _searchRows: _searchRows, _episodeRows: _episodeRows,
    _parseEpisode: _parseEpisode, _mp4Sources: _mp4Sources, _animeId: _animeId
  };
}
