// Zoko — AniList supplies the catalogue and MyAnimeList ids; Zoko's embed
// player (keyed entirely by MAL id) supplies playback. The embed page carries
// its whole player config in one blob: base64 of JSON XOR'd with the fixed
// key from the player's own obfuscate.js. Decoding it locally yields the HLS
// manifest, subtitle tracks and chapter markers with a single ordinary HTTPS
// request — no sources endpoint, decryption key chase or browser needed.
// Titles AniList cannot map to a MAL id cannot be addressed by the embed, so
// they are filtered out rather than listed as dead rows.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'zoko';
var VERSION = '1.0.2';
var SITE = 'https://zokoanime.video';
var ANILIST = 'https://graphql.anilist.co';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
var ZOKO_KEY = 'otaku-embed-v1';
var CACHE = {};

function getInfo() {
  return { name: 'Zoko', lang: 'en', baseUrl: SITE,
    logo: 'https://www.google.com/s2/favicons?sz=256&domain=zokoanime.video',
    type: 'anime', version: VERSION };
}
function getSettings() {
  return [
    { key: 'audioMode', label: 'Audio tracks', description: 'Show both subbed and dubbed episodes when available, or filter to one track.', type: 'enum', default: 'both', options: [{ value: 'both', label: 'Sub and dub' }, { value: 'sub', label: 'Sub only' }, { value: 'dub', label: 'Dub only' }] },
    { key: 'requestTimeoutMs', label: 'Request timeout', description: 'Maximum wait for each AniList or Zoko request.', type: 'enum', default: '12000', options: [{ value: '6000', label: '6 seconds' }, { value: '12000', label: '12 seconds' }, { value: '18000', label: '18 seconds' }] }
  ];
}
function _setting(key) {
  try {
    var all = typeof __settings !== 'undefined' && __settings ? __settings : {};
    var cfg = all[SOURCE_ID] || all.zoko || {};
    return cfg[key] == null ? null : cfg[key];
  } catch (e) { return null; }
}
function _int(value, fallback, min, max) {
  var n = parseInt(value, 10);
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function _config() {
  var mode = String(_setting('audioMode') || 'both').toLowerCase();
  if (mode !== 'sub' && mode !== 'dub') mode = 'both';
  return { audioMode: mode, timeoutMs: _int(_setting('requestTimeoutMs'), 12000, 3000, 25000) };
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
function _retryAfterMs(response) {
  var headers = (response && response.headers) || {};
  var value = '';
  if (typeof headers.get === 'function') {
    try { value = headers.get('retry-after') || ''; } catch (e) { value = ''; }
  } else {
    Object.keys(headers).forEach(function (k) {
      if (k.toLowerCase() === 'retry-after') value = String(headers[k] || '');
    });
  }
  var seconds = parseInt(value, 10);
  if (!isFinite(seconds) || seconds < 0) return 0;
  return Math.min(seconds * 1000, 4000);
}
// AniList rate-limits bursts (HTTP 429 on device when detail/search calls
// overlapped). Identical concurrent GraphQL calls share one request, and
// 429s retry with bounded backoff instead of failing the whole screen.
var _INFLIGHT = {};
function _requestJson(url, method, jsonBody, cacheTtlMs, cacheKey) {
  var key = cacheKey || url;
  if (cacheTtlMs) {
    var cached = _cacheGet(key);
    if (cached) return Promise.resolve(cached);
  }
  var inflightKey = (method || 'GET') + ' ' + url + ' ' + (jsonBody != null ? JSON.stringify(jsonBody) : '');
  if (_INFLIGHT[inflightKey]) return _INFLIGHT[inflightKey];
  var promise = _requestJsonAttempt(url, method, jsonBody, cacheTtlMs, key, 0);
  _INFLIGHT[inflightKey] = promise;
  promise.then(function () { delete _INFLIGHT[inflightKey]; }, function () { delete _INFLIGHT[inflightKey]; });
  return promise;
}
function _requestJsonAttempt(url, method, jsonBody, cacheTtlMs, key, attempt) {
  var opts = {
    method: method || 'GET',
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    timeoutMs: _config().timeoutMs
  };
  if (jsonBody != null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(jsonBody);
  }
  return fetch(url, opts).then(function (response) {
    return _readResponse(response).then(function (body) {
      var status = Number(response && response.status || 0);
      if (status === 429 && attempt < 3) {
        var wait = Math.max(_retryAfterMs(response), 700 * Math.pow(2, attempt));
        return new Promise(function (resolve) { setTimeout(resolve, wait); })
          .then(function () { return _requestJsonAttempt(url, method, jsonBody, cacheTtlMs, key, attempt + 1); });
      }
      if (status < 200 || status >= 300) {
        var error = new Error('Zoko HTTP ' + status + ' for ' + url);
        error.status = status;
        throw error;
      }
      if (_isChallenge(body)) throw new Error('Zoko: upstream presented a security challenge');
      var parsed;
      try { parsed = JSON.parse(String(body || 'null')); }
      catch (e) { throw new Error('Zoko: invalid JSON response'); }
      if (cacheTtlMs) _cachePut(key, parsed, cacheTtlMs);
      return parsed;
    });
  }).catch(function (err) {
    // One retry for transient network failures; HTTP statuses already threw
    // above with a status attached and are not retried here.
    if (!err || !err.status) {
      if (attempt < 1) {
        return new Promise(function (resolve) { setTimeout(resolve, 500); })
          .then(function () { return _requestJsonAttempt(url, method, jsonBody, cacheTtlMs, key, attempt + 1); });
      }
    }
    throw err;
  });
}
var MEDIA_FIELDS = 'id idMal episodes seasonYear format status averageScore ' +
  'title { english romaji native } ' +
  'coverImage { extraLarge large } genres description ' +
  'nextAiringEpisode { episode airingAt }';
function _graphql(query, variables, cacheTtlMs) {
  var key = 'gql:' + query + '|' + JSON.stringify(variables || {});
  return _requestJson(ANILIST, 'POST', { query: query, variables: variables || {} }, cacheTtlMs, key)
    .then(function (j) {
      if (!j || !j.data) {
        var message = j && j.errors && j.errors[0] && j.errors[0].message;
        throw new Error('AniList request failed' + (message ? ': ' + message : ''));
      }
      return j.data;
    });
}
function _anilistId(value) {
  var match = String(value || '').match(/zoko:\/\/anime\/(\d+)/i) ||
    String(value || '').match(/^(\d+)$/);
  return match ? Number(match[1]) : 0;
}
function _titleOf(media) {
  var t = (media && media.title) || {};
  return t.english || t.romaji || t.native || '';
}
// The app only accepts ongoing|completed|hiatus|cancelled|unknown; raw
// AniList values (FINISHED, RELEASING, …) crash its search normalization.
function _statusOf(raw) {
  var s = String(raw || '').toUpperCase();
  if (s === 'FINISHED') return 'completed';
  if (s === 'RELEASING' || s === 'NOT_YET_RELEASED') return 'ongoing';
  if (s === 'HIATUS') return 'hiatus';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'cancelled';
  return 'unknown';
}
function _result(media) {
  if (!media || !media.idMal || !_titleOf(media)) return null;
  var cover = (media.coverImage && (media.coverImage.extraLarge || media.coverImage.large)) || null;
  return {
    id: 'zoko://anime/' + media.id, url: 'zoko://anime/' + media.id,
    title: _titleOf(media), name: _titleOf(media),
    cover: cover, poster: cover,
    type: media.format === 'MOVIE' ? 'movie' : 'anime',
    sourceId: SOURCE_ID,
    year: media.seasonYear ? String(media.seasonYear) : null,
    score: typeof media.averageScore === 'number' ? media.averageScore : null,
    malId: Number(media.idMal),
    episodesCount: media.episodes || null,
    status: _statusOf(media.status)
  };
}
function _rows(list) {
  var out = [], seen = {};
  (Array.isArray(list) ? list : []).forEach(function (media) {
    var row = _result(media);
    if (row && !seen[row.id]) { seen[row.id] = 1; out.push(row); }
  });
  return out;
}
function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, _int(page, 1, 1, 100));
  var gql = 'query ($search: String, $page: Int) { Page(page: $page, perPage: 25) { media(search: $search, type: ANIME, isAdult: false, sort: SEARCH_MATCH) { ' + MEDIA_FIELDS + ' } } }';
  return _graphql(gql, { search: q, page: p }, 120000)
    .then(function (data) { return _rows(data && data.Page && data.Page.media); })
    .catch(function () { return []; });
}
function popular(opts) {
  var p = Math.max(1, _int(opts && opts.page, 1, 1, 100));
  var gql = 'query ($page: Int) { Page(page: $page, perPage: 25) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ' + MEDIA_FIELDS + ' } } }';
  return _graphql(gql, { page: p }, 300000)
    .then(function (data) { return _rows(data && data.Page && data.Page.media); })
    .catch(function () { return []; });
}
function getHome(opts) {
  var trendingGql = 'query { Page(page: 1, perPage: 20) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ' + MEDIA_FIELDS + ' } } }';
  var latestGql = 'query { Page(page: 1, perPage: 20) { media(type: ANIME, sort: UPDATED_AT_DESC, isAdult: false) { ' + MEDIA_FIELDS + ' } } }';
  function row(title, gql) {
    return _graphql(gql, {}, 300000).then(function (data) {
      var items = _rows(data && data.Page && data.Page.media);
      return items.length ? { title: title, items: items } : null;
    }).catch(function () { return null; });
  }
  return Promise.all([row('Trending Anime', trendingGql), row('Recently Updated', latestGql)])
    .then(function (rows) {
      return rows.filter(function (r) { return !!r; });
    });
}
function _episodeCount(media) {
  if (media && Number(media.episodes) > 0) return Number(media.episodes);
  if (media && media.nextAiringEpisode && Number(media.nextAiringEpisode.episode) > 1) {
    return Number(media.nextAiringEpisode.episode) - 1;
  }
  // Movies and one-shot formats sometimes report 0/null episodes on
  // AniList; they still have exactly one playable part.
  if (media && (media.format === 'MOVIE' || media.format === 'OVA' || media.format === 'ONA' || media.format === 'SPECIAL')) return 1;
  return 0;
}
function _episode(malId, number, category) {
  var url = 'zoko://episode/' + malId + '/' + number + '/' + category;
  return {
    id: url, url: url, number: number,
    title: 'Episode ' + number,
    category: category, sourceId: SOURCE_ID, type: 'anime'
  };
}
function getDetail(url, opts) {
  var id = _anilistId(url);
  if (!id) return Promise.reject(new Error('Zoko: missing AniList id'));
  var cfg = _config();
  var gql = 'query ($id: Int) { Media(id: $id, type: ANIME) { ' + MEDIA_FIELDS + ' } }';
  return _graphql(gql, { id: id }, 300000).then(function (data) {
    var media = data && data.Media;
    if (!media || !media.idMal) throw new Error('Zoko: AniList returned no MAL mapping for this title');
    var total = _episodeCount(media);
    var episodes = [];
    for (var n = 1; n <= total; n++) {
      if (cfg.audioMode !== 'dub') episodes.push(_episode(media.idMal, n, 'sub'));
      if (cfg.audioMode !== 'sub') episodes.push(_episode(media.idMal, n, 'dub'));
    }
    var item = _result(media) || {
      id: 'zoko://anime/' + id, url: 'zoko://anime/' + id,
      title: _titleOf(media) || String(id), type: 'anime', sourceId: SOURCE_ID
    };
    item.description = String(media.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    item.genres = Array.isArray(media.genres) ? media.genres : [];
    item.episodes = episodes;
    item.episodeCount = episodes.length;
    item.subCount = episodes.filter(function (e) { return e.category === 'sub'; }).length;
    item.dubCount = episodes.filter(function (e) { return e.category === 'dub'; }).length;
    item.malId = Number(media.idMal);
    return item;
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) { return detail.episodes || []; });
}
function _parseEpisode(value) {
  var match = String(value || '').match(/^zoko:\/\/episode\/(\d+)\/(\d+)\/(sub|dub)$/i);
  if (!match) throw new Error('Zoko: invalid episode URL');
  return { malId: match[1], number: Number(match[2]), category: match[3].toLowerCase() };
}
function _b64Bytes(b64) {
  var host = (typeof base64ToBytes !== 'undefined') ? base64ToBytes : null;
  if (host) {
    try { return Array.prototype.slice.call(host(String(b64 || ''))); } catch (e) { /* fall through */ }
  }
  var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var clean = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  var out = [], value = 0, bits = 0;
  for (var i = 0; i < clean.length; i++) {
    var ch = clean.charAt(i);
    if (ch === '=') break;
    var n = alphabet.indexOf(ch);
    if (n < 0) continue;
    value = (value << 6) | n;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  return out;
}
function _utf8(bytes) {
  var s = '', i = 0;
  while (i < bytes.length) {
    var c = bytes[i++];
    if (c < 0x80) { s += String.fromCharCode(c); continue; }
    if (c < 0xE0 && i < bytes.length) { s += String.fromCharCode(((c & 0x1F) << 6) | (bytes[i++] & 0x3F)); continue; }
    if (c < 0xF0 && i + 1 < bytes.length) {
      s += String.fromCharCode(((c & 0x0F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F));
      continue;
    }
    if (i + 2 >= bytes.length) break;
    var cp = (((c & 0x07) << 18) | ((bytes[i++] & 0x3F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F)) - 0x10000;
    if (cp < 0 || cp > 0x10FFFF) continue;
    s += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
  }
  return s;
}
function _zokoConfig(html) {
  var blob = (String(html || '').match(/window\.__P\s*=\s*"([^"]+)"/) || [])[1];
  if (!blob) return null;
  var bytes = _b64Bytes(blob);
  var out = [];
  for (var i = 0; i < bytes.length; i++) out.push(bytes[i] ^ ZOKO_KEY.charCodeAt(i % ZOKO_KEY.length));
  try { return JSON.parse(_utf8(out)); } catch (e) { return null; }
}
function _chapters(list) {
  var out = [];
  (Array.isArray(list) ? list : []).forEach(function (ch) {
    if (!ch || typeof ch.start !== 'number' || typeof ch.end !== 'number') return;
    out.push({ start: ch.start, end: ch.end, title: ch.title || '' });
  });
  return out.length ? out : null;
}
function getVideoSources(episodeUrl, opts) {
  var episode;
  try { episode = _parseEpisode(episodeUrl); }
  catch (e) { return Promise.resolve([]); }
  var embed = SITE + '/stream/mal/' + encodeURIComponent(episode.malId) + '/' + episode.number + '/' + episode.category;
  return fetch(embed, {
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': SITE + '/'
    },
    timeoutMs: _config().timeoutMs
  }).then(function (response) {
    return _readResponse(response).then(function (body) {
      var status = Number(response && response.status || 0);
      if (status < 200 || status >= 300) throw new Error('Zoko HTTP ' + status);
      if (_isChallenge(body)) throw new Error('Zoko: upstream presented a security challenge');
      var cfg = _zokoConfig(body);
      if (!cfg || !cfg.src || !/^https:\/\//i.test(cfg.src)) {
        throw new Error('Zoko: no stream in embed config');
      }
      var subtitles = [], seen = {};
      (cfg.subtitles || []).forEach(function (t) {
        if (!t || !t.src || seen[t.src]) return;
        seen[t.src] = 1;
        subtitles.push({
          url: t.src, lang: t.lang || 'en', label: t.label || t.lang || 'English',
          format: /\.srt(\?|$)/i.test(t.src) ? 'srt' : 'vtt',
          'default': !!t['default']
        });
      });
      var hdrs = { 'User-Agent': UA, 'Referer': SITE + '/', 'Origin': SITE };
      var chapters = _chapters(cfg.chapters);
      function pack(url, label) {
        var stream = {
          url: url, quality: 'Auto', label: label,
          type: 'hls', container: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4',
          headers: hdrs, kind: episode.category, audio: episode.category,
          audioLang: episode.category === 'dub' ? 'en' : 'ja',
          subtitles: subtitles, isActive: false
        };
        if (chapters) stream.chapters = chapters;
        return stream;
      }
      var out = [pack(cfg.src, 'Zoko ' + (episode.category === 'dub' ? 'Dub' : 'Sub'))];
      if (cfg.backup_src && cfg.backup_src !== cfg.src && /^https:\/\//i.test(cfg.backup_src)) {
        out.push(pack(cfg.backup_src, 'Zoko Backup ' + (episode.category === 'dub' ? 'Dub' : 'Sub')));
      }
      out[0].isActive = true;
      return out;
    });
  }).catch(function (error) {
    console.warn('Zoko playback failed:', String(error && error.message || error));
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
    _parseEpisode: _parseEpisode, _zokoConfig: _zokoConfig, _result: _result, _episodeCount: _episodeCount, _statusOf: _statusOf
  };
}
