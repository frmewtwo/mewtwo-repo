// KickAssAnime — public JSON API at /api. Search is a POST to /search; series
// detail, available audio languages and paged episode lists are GETs under
// /show/<slug>. Playback resolves through the episode's server list: each
// server is a cat-player embed whose page carries the HLS manifest URL and
// subtitle tracks in its island props. The master playlist keeps adaptive
// renditions and its AUDIO group (multi-audio where dubbed); the segment CDN
// requires the embed Referer/Origin headers, which are preserved on every
// stream. Signed/embedding URLs are resolved fresh per request, never cached.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'kickassanime';
var VERSION = '1.0.1';
var SITE = 'https://kaa.lt';
var API = SITE + '/api';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
var CACHE = {};

function getInfo() {
  return { name: 'KickAssAnime', lang: 'en', baseUrl: SITE,
    logo: 'https://www.google.com/s2/favicons?sz=256&domain=kaa.lt',
    type: 'anime', version: VERSION };
}
function getSettings() {
  return [
    { key: 'audioMode', label: 'Audio tracks', description: 'Show both subbed and dubbed episodes when available, or filter to one track.', type: 'enum', default: 'both', options: [{ value: 'both', label: 'Sub and dub' }, { value: 'sub', label: 'Sub only' }, { value: 'dub', label: 'Dub only' }] },
    { key: 'requestTimeoutMs', label: 'Request timeout', description: 'Maximum wait for each KickAssAnime API request.', type: 'enum', default: '12000', options: [{ value: '6000', label: '6 seconds' }, { value: '12000', label: '12 seconds' }, { value: '18000', label: '18 seconds' }] }
  ];
}
function _setting(key) {
  try {
    var all = typeof __settings !== 'undefined' && __settings ? __settings : {};
    var cfg = all[SOURCE_ID] || all.kickassanime || {};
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
function _request(method, path, jsonBody, cacheTtlMs) {
  var url = API + path;
  var cacheKey = method + ':' + path;
  if (cacheTtlMs && method === 'GET') {
    var cached = _cacheGet(cacheKey);
    if (cached) return Promise.resolve(cached);
  }
  var opts = {
    method: method,
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': SITE + '/'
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
      if (status < 200 || status >= 300) {
        var error = new Error('KickAssAnime HTTP ' + status + ' for ' + path);
        error.status = status;
        throw error;
      }
      if (_isChallenge(body)) throw new Error('KickAssAnime: upstream presented a security challenge');
      var parsed;
      try { parsed = JSON.parse(String(body || 'null')); }
      catch (e) { throw new Error('KickAssAnime: invalid JSON response'); }
      if (cacheTtlMs && method === 'GET') _cachePut(cacheKey, parsed, cacheTtlMs);
      return parsed;
    });
  });
}
function _getJson(path, cacheTtlMs) { return _request('GET', path, null, cacheTtlMs); }
function _slugOf(value) {
  var match = String(value || '').match(/kickassanime:\/\/show\/([^/]+)/i) ||
    String(value || '').match(/\/anime\/([^/?#]+)/i) ||
    String(value || '').match(/^([a-z0-9][a-z0-9-]*)$/i);
  return match ? match[1] : '';
}
function _posterUrl(item) {
  var poster = item && item.poster;
  if (poster && poster.hq) return SITE + '/image/poster/' + poster.hq + '.jpg';
  if (poster && poster.sm) return SITE + '/image/poster/' + poster.sm + '.jpg';
  return '';
}
function _bannerUrl(item) {
  var banner = item && item.banner;
  if (banner && banner.hq) return SITE + '/image/banner/' + banner.hq + '.jpg';
  return '';
}
// The app only accepts ongoing|completed|hiatus|cancelled|unknown; the raw
// upstream values (currently_airing, finished_airing) crash its search
// normalization, so they are mapped here in one place.
function _statusOf(raw) {
  var s = String(raw || '').toLowerCase();
  if (s === 'currently_airing' || s === 'airing' || s === 'releasing' || s === 'ongoing') return 'ongoing';
  if (s === 'finished_airing' || s === 'finished' || s === 'completed' || s === 'ended') return 'completed';
  if (s === 'hiatus') return 'hiatus';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'unknown';
}
function _result(item) {
  if (!item || !item.slug || !(item.title_en || item.title)) return null;
  var cover = _posterUrl(item) || null;
  return {
    id: item.slug, url: item.slug,
    title: item.title_en || item.title, name: item.title_en || item.title,
    cover: cover, poster: cover,
    type: 'anime', sourceId: SOURCE_ID,
    year: item.year ? String(item.year) : null,
    status: _statusOf(item.status)
  };
}
function _rows(list) {
  var out = [], seen = {};
  (Array.isArray(list) ? list : []).forEach(function (item) {
    var row = _result(item);
    if (row && !seen[row.id]) { seen[row.id] = 1; out.push(row); }
  });
  return out;
}
function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, _int(page, 1, 1, 100));
  if (p > 1) return Promise.resolve([]);
  return _request('POST', '/search', { query: q }, 0)
    .then(function (j) { return _rows(j); })
    .catch(function () { return []; });
}
function popular(opts) {
  return _getJson('/show/recent', 300000).then(function (j) {
    var rows = _rows(j && j.result);
    if (rows.length) return rows;
    return _getJson('/home_data', 300000).then(function (home) {
      return _rows(home && home.recent_update);
    });
  }).catch(function () { return []; });
}
function getHome(opts) {
  return _getJson('/home_data', 300000).then(function (home) {
    var rows = [];
    var recent = _rows(home && home.recent_update);
    if (recent.length) rows.push({ title: 'Recent Updates', items: recent.slice(0, 36) });
    ['trending', 'popular', 'top_airing', 'featured'].forEach(function (key) {
      var items = _rows(home && home[key]);
      if (items.length) {
        rows.push({ title: key === 'top_airing' ? 'Top Airing' : key.charAt(0).toUpperCase() + key.slice(1), items: items.slice(0, 30) });
      }
    });
    return rows;
  }).catch(function () { return []; });
}
function _kindOf(locale) {
  return String(locale || '').toLowerCase().indexOf('en') === 0 ? 'dub' : 'sub';
}
function _episodeUrl(slug, epSlug, locale) {
  return 'kickassanime://episode/' + encodeURIComponent(slug) + '/' +
    encodeURIComponent(epSlug) + '/' + encodeURIComponent(locale);
}
function _episodePage(slug, locale, page, anchorEp) {
  var path = '/show/' + encodeURIComponent(slug) + '/episodes?ep=' +
    encodeURIComponent(anchorEp || 1) + '&page=' + encodeURIComponent(page) +
    '&lang=' + encodeURIComponent(locale || 'ja-JP');
  return _getJson(path, 300000);
}
function _localeEpisodes(slug, locale) {
  return _episodePage(slug, locale, 1, 1).then(function (first) {
    var byNumber = {};
    var pages = [];
    function take(list) {
      (Array.isArray(list) ? list : []).forEach(function (ep) {
        if (!ep || !ep.slug || !(Number(ep.episode_number) > 0)) return;
        byNumber[Number(ep.episode_number)] = ep;
      });
    }
    take(first && first.result);
    var pageList = (first && first.pages) || [];
    pageList.forEach(function (pg) {
      if (pg && Number(pg.number) > 1) pages.push(Number(pg.number));
    });
    pages = pages.slice(0, 40);
    function next(i) {
      if (i >= pages.length) return Promise.resolve(byNumber);
      return _episodePage(slug, locale, pages[i], 1)
        .then(function (j) { take(j && j.result); })
        .catch(function () { return null; })
        .then(function () { return next(i + 1); });
    }
    return next(0);
  }).catch(function () { return {}; });
}
function getDetail(url, opts) {
  var slug = _slugOf(url);
  if (!slug) return Promise.reject(new Error('KickAssAnime: missing show slug'));
  var cfg = _config();
  return _getJson('/show/' + encodeURIComponent(slug), 300000).then(function (j) {
    if (!j || !j.slug) throw new Error('KickAssAnime returned no show data');
    return _getJson('/show/' + encodeURIComponent(slug) + '/language', 300000)
      .catch(function () { return null; })
      .then(function (langJson) {
        var locales = (langJson && langJson.result) || j.locales || ['ja-JP'];
        var wanted = locales.filter(function (locale) {
          var kind = _kindOf(locale);
          if (cfg.audioMode === 'sub') return kind === 'sub';
          if (cfg.audioMode === 'dub') return kind === 'dub';
          return true;
        });
        if (!wanted.length) wanted = locales.slice(0, 1);
        var jobs = wanted.map(function (locale) {
          return _localeEpisodes(slug, locale).then(function (map) {
            return { locale: locale, map: map };
          });
        });
        return Promise.all(jobs).then(function (perLocale) {
          var episodes = [];
          perLocale.forEach(function (entry) {
            var kind = _kindOf(entry.locale);
            Object.keys(entry.map).forEach(function (numKey) {
              var ep = entry.map[numKey];
              var number = Number(ep.episode_number);
              var epSlug = 'ep-' + number + '-' + ep.slug;
              var epUrl = _episodeUrl(slug, epSlug, entry.locale);
              var thumb = ep.thumbnail && ep.thumbnail.hq
                ? SITE + '/image/thumbnail/' + ep.thumbnail.hq + '.jpg' : null;
              episodes.push({
                id: epUrl, url: epUrl, number: number,
                title: 'Episode ' + number,
                category: kind, locale: entry.locale,
                thumbnail: thumb,
                sourceId: SOURCE_ID, type: 'anime'
              });
            });
          });
          episodes.sort(function (a, b) {
            if (a.number !== b.number) return a.number - b.number;
            return a.category === b.category ? 0 : (a.category === 'sub' ? -1 : 1);
          });
          var item = _result(j) || { id: slug, url: slug, title: j.title_en || j.title || slug, type: 'anime', sourceId: SOURCE_ID };
          item.cover = _posterUrl(j) || item.cover || null;
          item.poster = item.cover;
          item.banner = _bannerUrl(j) || null;
          item.description = j.synopsis || '';
          item.genres = Array.isArray(j.genres) ? j.genres : [];
          item.status = _statusOf(j.status);
          if (j.year) item.year = String(j.year);
          item.episodes = episodes;
          item.episodeCount = episodes.length;
          item.subCount = episodes.filter(function (e) { return e.category === 'sub'; }).length;
          item.dubCount = episodes.filter(function (e) { return e.category === 'dub'; }).length;
          item.audioLocales = locales;
          return item;
        });
      });
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) { return detail.episodes || []; });
}
function _parseEpisode(value) {
  var match = String(value || '').match(/^kickassanime:\/\/episode\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (!match) throw new Error('KickAssAnime: invalid episode URL');
  function part(text) { try { return decodeURIComponent(text); } catch (e) { return text; } }
  return { slug: part(match[1]), epSlug: part(match[2]), locale: part(match[3]) };
}
function _decodeEntities(text) {
  return String(text || '')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function _embedMedia(html) {
  var decoded = _decodeEntities(html);
  var manifest = (decoded.match(/"manifest":\[0,"([^"]+)"/) || [])[1] || '';
  var subtitles = [], seen = {};
  var re = /"language":\[0,"([^"]+)"\],"name":\[0,"([^"]+)"\],"src":\[0,"([^"]+)"/g;
  var match;
  while ((match = re.exec(decoded)) !== null) {
    if (seen[match[3]]) continue;
    seen[match[3]] = 1;
    subtitles.push({
      url: match[3], lang: match[1], label: match[2],
      format: /\.srt(\?|$)/i.test(match[3]) ? 'srt' : 'vtt', 'default': false
    });
  }
  return { manifest: manifest, subtitles: subtitles };
}
function _fetchText(url, referer) {
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': referer || SITE + '/'
    },
    timeoutMs: _config().timeoutMs
  }).then(function (response) {
    return _readResponse(response).then(function (body) {
      var status = Number(response && response.status || 0);
      if (status < 200 || status >= 300) {
        var error = new Error('KickAssAnime HTTP ' + status + ' for ' + url);
        error.status = status;
        throw error;
      }
      if (_isChallenge(body)) throw new Error('KickAssAnime: upstream presented a security challenge');
      return String(body || '');
    });
  });
}
function getVideoSources(episodeUrl, opts) {
  var episode;
  try { episode = _parseEpisode(episodeUrl); }
  catch (e) { return Promise.resolve([]); }
  var kind = _kindOf(episode.locale);
  var path = '/show/' + encodeURIComponent(episode.slug) + '/episode/' + encodeURIComponent(episode.epSlug);
  return _request('GET', path, null, 0).then(function (j) {
    var servers = (j && j.servers) || [];
    var jobs = servers.map(function (server) {
      if (!server || !server.src || !/^https:\/\//i.test(server.src)) return Promise.resolve([]);
      var base = (server.src.match(/^(https?:\/\/[^/]+)/i) || [])[1] || SITE;
      return _fetchText(server.src, SITE + '/').then(function (html) {
        var media = _embedMedia(html);
        if (!media.manifest) return [];
        var langBase = String(episode.locale).split('-')[0].toLowerCase();
        return [{
          url: media.manifest, quality: 'Auto',
          label: 'KickAssAnime ' + (server.name || 'HLS') + ' ' + (kind === 'dub' ? 'Dub' : 'Sub'),
          type: 'hls', container: 'hls',
          headers: { 'User-Agent': UA, 'Referer': base + '/', 'Origin': base },
          kind: kind, audio: kind, audioLang: langBase || 'ja',
          subtitles: media.subtitles,
          isActive: false
        }];
      }).catch(function () { return []; });
    });
    return Promise.all(jobs).then(function (perServer) {
      var out = [], seen = {};
      perServer.forEach(function (list) {
        list.forEach(function (stream) {
          if (seen[stream.url]) return;
          seen[stream.url] = 1;
          out.push(stream);
        });
      });
      if (out.length) out[0].isActive = true;
      return out;
    });
  }).catch(function (error) {
    console.warn('KickAssAnime playback failed:', String(error && error.message || error));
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
    _parseEpisode: _parseEpisode, _embedMedia: _embedMedia, _result: _result, _kindOf: _kindOf, _statusOf: _statusOf
  };
}
