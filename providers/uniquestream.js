// UniqueStream (AnimeStream) — public JSON API at /api/v1. Catalogue, series
// detail and season episode lists are plain JSON; playback is resolved fresh
// per request from /episode/<id>/media/hls/<locale>, whose response carries a
// signed playlist per audio locale (versions.hls) plus external subtitle
// tracks. Signed playlist URLs are never cached. Audio locales are separate
// encodes (Japanese original plus dubs), so each version becomes its own
// stream labelled by its actual locale; the audio-mode setting filters
// between the original (sub) and dubbed versions.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'uniquestream';
var VERSION = '1.0.2';
var SITE = 'https://anime.uniquestream.net';
var API = SITE + '/api/v1';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
var CACHE = {};

function getInfo() {
  return { name: 'UniqueStream', lang: 'en', baseUrl: SITE,
    logo: 'https://www.google.com/s2/favicons?sz=256&domain=anime.uniquestream.net',
    type: 'anime', version: VERSION };
}
function getSettings() {
  return [
    { key: 'audioMode', label: 'Audio tracks', description: 'Show both the original Japanese audio and dubs when available, or filter to one.', type: 'enum', default: 'both', options: [{ value: 'both', label: 'Sub and dub' }, { value: 'sub', label: 'Sub only' }, { value: 'dub', label: 'Dub only' }] },
    { key: 'requestTimeoutMs', label: 'Request timeout', description: 'Maximum wait for each UniqueStream API request.', type: 'enum', default: '12000', options: [{ value: '6000', label: '6 seconds' }, { value: '12000', label: '12 seconds' }, { value: '18000', label: '18 seconds' }] }
  ];
}
function _setting(key) {
  try {
    var all = typeof __settings !== 'undefined' && __settings ? __settings : {};
    var cfg = all[SOURCE_ID] || all.uniquestream || {};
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
// In-flight dedupe + bounded concurrency. The app routinely asks for the
// same detail/episodes concurrently (detail screen, matcher probe, playback
// resolve); without dedupe a 24-season show tripled to ~450 requests and
// jammed the app's JS queue for over ten seconds. Identical concurrent
// paths now share one request, and at most eight fetches run at once.
var _INFLIGHT = {};
var _ACTIVE = 0;
var _WAITERS = [];
function _acquire() {
  if (_ACTIVE < 8) { _ACTIVE++; return Promise.resolve(); }
  return new Promise(function (resolve) { _WAITERS.push(resolve); });
}
function _release() {
  var next = _WAITERS.shift();
  if (next) next();
  else _ACTIVE--;
}
function _getJson(path, cacheTtlMs) {
  var url = API + path;
  var cacheKey = 'json:' + path;
  if (cacheTtlMs) {
    var cached = _cacheGet(cacheKey);
    if (cached) return Promise.resolve(cached);
  }
  var inflight = _INFLIGHT[path];
  if (inflight) return inflight;
  var promise = _acquire().then(function () {
    return fetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': SITE + '/'
      },
      timeoutMs: _config().timeoutMs
    }).then(function (response) {
      return _readResponse(response).then(function (body) {
        var status = Number(response && response.status || 0);
        if (status < 200 || status >= 300) {
          var error = new Error('UniqueStream HTTP ' + status + ' for ' + path);
          error.status = status;
          throw error;
        }
        if (_isChallenge(body)) throw new Error('UniqueStream: upstream presented a security challenge');
        var parsed;
        try { parsed = JSON.parse(String(body || 'null')); }
        catch (e) { throw new Error('UniqueStream: invalid JSON response'); }
        if (cacheTtlMs) _cachePut(cacheKey, parsed, cacheTtlMs);
        return parsed;
      });
    });
  }).then(function (value) {
    _release();
    delete _INFLIGHT[path];
    return value;
  }, function (err) {
    _release();
    delete _INFLIGHT[path];
    throw err;
  });
  _INFLIGHT[path] = promise;
  return promise;
}
function _seriesId(value) {
  // Content ids are not always alphanumeric: trending rows use dv_4047-style
  // ids with underscores, which a strict alphanumeric match rejected and
  // made getDetail throw "missing series id" for those titles.
  var match = String(value || '').match(/uniquestream:\/\/series\/([^/]+)/i) ||
    String(value || '').match(/\/series\/([^/?#]+)/i) ||
    String(value || '').match(/^([A-Za-z0-9_-]+)$/);
  return match ? match[1] : '';
}
function _posterOf(item) {
  if (!item) return '';
  if (typeof item.image === 'string' && item.image) return item.image;
  var images = item.images || [];
  for (var i = 0; i < images.length; i++) {
    if (images[i] && images[i].type === 'poster_tall' && images[i].url) return images[i].url;
  }
  for (var j = 0; j < images.length; j++) {
    if (images[j] && images[j].url) return images[j].url;
  }
  return '';
}
function _result(item) {
  if (!item || !item.content_id || !item.title) return null;
  return {
    id: item.content_id, url: item.content_id, title: item.title, name: item.title,
    cover: _posterOf(item) || null, poster: _posterOf(item) || null,
    type: item.type === 'movie' ? 'movie' : 'anime', sourceId: SOURCE_ID,
    subbed: !!item.subbed, dubbed: !!item.dubbed
  };
}
function _rows(list) {
  var out = [], seen = {};
  (list || []).forEach(function (item) {
    var row = _result(item);
    if (row && !seen[row.id]) { seen[row.id] = 1; out.push(row); }
  });
  return out;
}
function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, _int(page, 1, 1, 100));
  return _getJson('/search?query=' + encodeURIComponent(q) + '&page=' + p, 120000)
    .then(function (j) {
      var series = _rows(j && j.series);
      var movies = _rows(j && j.movies);
      var seen = {}, out = [];
      series.concat(movies).forEach(function (row) {
        if (!seen[row.id]) { seen[row.id] = 1; out.push(row); }
      });
      return out;
    })
    .catch(function () { return []; });
}
function popular(opts) {
  return _getJson('/videos/popular', 300000).then(function (j) {
    return _rows(Array.isArray(j) ? j : (j && j.data) || []);
  }).catch(function () { return []; });
}
function getHome(opts) {
  var rows = [];
  function trending() {
    return _getJson('/videos/trending', 300000).then(function (j) {
      var items = _rows((j && j.data) || []);
      if (items.length) rows.push({ title: 'Trending', items: items.slice(0, 30) });
    }).catch(function () { return null; });
  }
  function popularRow() {
    return popular(opts).then(function (items) {
      if (items.length) rows.push({ title: 'Popular', items: items.slice(0, 30) });
    }).catch(function () { return null; });
  }
  return trending().then(popularRow).then(function () { return rows; });
}
function _seasonEpisodes(seasonId, seriesId, seasonNumber, expectedCount) {
  // The API caps limit at 20, so walk pages until the season is complete.
  var PAGE_SIZE = 20;
  function fetchPage(page) {
    var path = '/season/' + encodeURIComponent(seasonId) + '/episodes?page=' + page +
      '&limit=' + PAGE_SIZE + '&order_by=asc';
    return _getJson(path, 300000).catch(function () { return []; });
  }
  function collect(page, acc) {
    return fetchPage(page).then(function (list) {
      var rows = Array.isArray(list) ? list : [];
      var merged = acc.concat(rows);
      var wanted = Number(expectedCount) > 0 ? Number(expectedCount) : 0;
      if (rows.length < PAGE_SIZE) return merged;
      if (wanted && merged.length >= wanted) return merged;
      if (page >= 60) return merged;
      return collect(page + 1, merged);
    });
  }
  return collect(1, []).then(function (all) {
    var out = [];
    all.forEach(function (ep) {
      if (!ep || !ep.content_id) return;
      var number = Number(ep.episode_number);
      if (!(number > 0)) return;
      var url = 'uniquestream://episode/' + encodeURIComponent(seriesId) + '/' +
        encodeURIComponent(seasonId) + '/' + encodeURIComponent(ep.content_id);
      out.push({
        id: url, url: url, number: number, apiNumber: number,
        title: ep.title || ('Episode ' + number),
        category: 'sub', season: seasonNumber || null,
        singleEpisodeSeason: Number(expectedCount) === 1,
        thumbnail: ep.image || null,
        sourceId: SOURCE_ID, type: 'anime'
      });
    });
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  }).catch(function () { return []; });
}
var _DETAIL_INFLIGHT = {};
function getDetail(url, opts) {
  var id = _seriesId(url);
  if (!id) return Promise.reject(new Error('UniqueStream: missing series id'));
  // The app asks for this concurrently from the detail screen, the matcher
  // probe and playback. Share one in-flight build (and briefly cache the
  // result) instead of rebuilding a 1,200-episode list three times.
  var cachedDetail = _cacheGet('detail:' + id);
  if (cachedDetail) return Promise.resolve(cachedDetail);
  if (_DETAIL_INFLIGHT[id]) return _DETAIL_INFLIGHT[id];
  var promise = _getJson('/series/' + encodeURIComponent(id), 300000).then(function (j) {
    if (!j || !j.content_id) throw new Error('UniqueStream returned no series data');
    var seasons = Array.isArray(j.seasons) ? j.seasons : [];
    var jobs = seasons.map(function (season) {
      return _seasonEpisodes(season.content_id, id, season.season_number, season.episode_count);
    });
    return Promise.all(jobs).then(function (perSeason) {
      var merged = [];
      perSeason.forEach(function (list) { merged = merged.concat(list); });
      // Single-episode seasons are specials whose API numbering restarts at
      // 1 (One Piece has several). The app resolves a canonical episode by
      // POSITION in this list, so a special sitting ahead of, or colliding
      // with, the real episode 1 makes playback fetch the special instead
      // (observed on device: ep 1 resolved to a coming-soon special).
      // Main-run seasons keep their order first, specials go last, and the
      // merged list is renumbered 1..N so numbers are unique and monotone
      // under any app-side reordering. The API number stays in apiNumber.
      var episodes = merged.filter(function (e) { return !e.singleEpisodeSeason; })
        .concat(merged.filter(function (e) { return !!e.singleEpisodeSeason; }));
      episodes.forEach(function (entry, index) {
        entry.number = index + 1;
        delete entry.singleEpisodeSeason;
      });
      var item = _result(j) || { id: id, url: id, title: j.title || id, type: 'anime', sourceId: SOURCE_ID };
      item.cover = _posterOf(j) || null;
      item.poster = item.cover;
      item.description = j.description || '';
      item.genres = (j.genre || []).map(function (g) { return g && g.title; }).filter(Boolean);
      item.rating = j.rating_avg || null;
      item.episodes = episodes;
      item.episodeCount = episodes.length;
      item.subCount = episodes.length;
      item.dubCount = 0;
      if (j.audio_locales && j.audio_locales.length) item.audioLocales = j.audio_locales;
      if (j.subtitle_locales && j.subtitle_locales.length) item.subtitleLocales = j.subtitle_locales;
      return item;
    });
  });
  _DETAIL_INFLIGHT[id] = promise;
  promise.then(function (value) {
    delete _DETAIL_INFLIGHT[id];
    _cachePut('detail:' + id, value, 300000);
  }, function () {
    delete _DETAIL_INFLIGHT[id];
  });
  return promise;
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) { return detail.episodes || []; });
}
function _parseEpisode(value) {
  var match = String(value || '').match(/^uniquestream:\/\/episode\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (!match) throw new Error('UniqueStream: invalid episode URL');
  function part(text) { try { return decodeURIComponent(text); } catch (e) { return text; } }
  return { seriesId: part(match[1]), seasonId: part(match[2]), episodeId: part(match[3]) };
}
function _langLabel(locale) {
  var base = String(locale || '').split('-')[0] || '';
  var names = { ja: 'Japanese', en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ru: 'Russian', pl: 'Polish', ar: 'Arabic', ko: 'Korean', zh: 'Chinese' };
  return names[base] || base.toUpperCase() || 'Unknown';
}
function _subtitles(list) {
  var out = [], seen = {};
  (list || []).forEach(function (t) {
    if (!t || !t.url || !/^https:\/\//i.test(t.url)) return;
    var key = t.url + '|' + (t.language || '');
    if (seen[key]) return;
    seen[key] = 1;
    out.push({
      url: t.url, lang: t.language || 'en', label: _langLabel(t.language),
      format: /\.vtt(\?|$)/i.test(t.url) ? 'vtt' : (/\.srt(\?|$)/i.test(t.url) ? 'srt' : 'vtt'),
      'default': false
    });
  });
  return out;
}
function _mediaVersions(media) {
  var versions = [];
  function push(entry) {
    if (!entry || !entry.playlist || !/^https:\/\//i.test(entry.playlist)) return;
    versions.push(entry);
  }
  if (media && media.hls) push(media.hls);
  var list = media && media.versions && media.versions.hls;
  (Array.isArray(list) ? list : []).forEach(push);
  var seen = {}, out = [];
  versions.forEach(function (entry) {
    var locale = entry.locale || '';
    if (seen[locale]) return;
    seen[locale] = 1;
    out.push(entry);
  });
  return out;
}
function getVideoSources(episodeUrl, opts) {
  var episode;
  try { episode = _parseEpisode(episodeUrl); }
  catch (e) { return Promise.resolve([]); }
  var cfg = _config();
  var hdrs = { 'User-Agent': UA, 'Referer': SITE + '/', 'Origin': SITE };
  function fetchMedia(locale) {
    return _getJson('/episode/' + encodeURIComponent(episode.episodeId) + '/media/hls/' + encodeURIComponent(locale), 0);
  }
  return fetchMedia('ja-JP').catch(function () { return fetchMedia('en-US'); })
    .then(function (media) {
      var versions = _mediaVersions(media);
      if (!versions.length) throw new Error('UniqueStream: no playable media version');
      var streams = [];
      versions.forEach(function (entry) {
        var locale = entry.locale || '';
        var isOriginal = !!entry.original;
        var langBase = String(locale).split('-')[0].toLowerCase();
        var kind = isOriginal || langBase === 'ja' ? 'sub' : 'dub';
        if (cfg.audioMode === 'sub' && kind !== 'sub') return;
        if (cfg.audioMode === 'dub' && kind !== 'dub') return;
        streams.push({
          url: entry.playlist, quality: 'Auto',
          label: 'UniqueStream ' + _langLabel(locale) + (kind === 'sub' ? ' (sub)' : ' (dub)'),
          type: 'hls', container: 'hls',
          headers: hdrs, kind: kind, audio: kind,
          audioLang: langBase || 'ja',
          subtitles: _subtitles(entry.subtitles),
          isActive: false
        });
      });
      if (streams.length) streams[0].isActive = true;
      return streams;
    })
    .catch(function (error) {
      console.warn('UniqueStream playback failed:', String(error && error.message || error));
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
    _parseEpisode: _parseEpisode, _mediaVersions: _mediaVersions, _result: _result, _seriesId: _seriesId
  };
}
