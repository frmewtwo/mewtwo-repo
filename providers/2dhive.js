// 2DHive — SSR catalogue keyed by MyAnimeList id (/anime?anime=<malId>),
// JSON search at /api/search, and playback through the MegaPlay server only.
// The other listed servers are deliberately not used: BabaStream gates its
// resolver behind a proof-of-work CAPTCHA and ani.pm behind a partner-player
// session, both of which are excluded by design. MegaPlay's embed page hands
// out a data-id whose getSourcesNew payload is AES-256-CBC encrypted with the
// player's own public keys; it is decrypted locally in pure JavaScript, which
// also yields subtitle tracks and intro/outro markers. Stream URLs are
// resolved fresh per request and never cached.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : '2dhive';
var VERSION = '1.0.1';
var SITE = 'https://2dhive.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
var CACHE = {};

function getInfo() {
  return { name: '2DHive', lang: 'en', baseUrl: SITE,
    logo: 'https://www.google.com/s2/favicons?sz=256&domain=2dhive.com',
    type: 'anime', version: VERSION };
}
function getSettings() {
  return [
    { key: 'audioMode', label: 'Audio tracks', description: 'Show both subbed and dubbed episodes when available, or filter to one track.', type: 'enum', default: 'both', options: [{ value: 'both', label: 'Sub and dub' }, { value: 'sub', label: 'Sub only' }, { value: 'dub', label: 'Dub only' }] },
    { key: 'requestTimeoutMs', label: 'Request timeout', description: 'Maximum wait for each 2DHive or player request.', type: 'enum', default: '12000', options: [{ value: '6000', label: '6 seconds' }, { value: '12000', label: '12 seconds' }, { value: '18000', label: '18 seconds' }] }
  ];
}
function _setting(key) {
  try {
    var all = typeof __settings !== 'undefined' && __settings ? __settings : {};
    var cfg = all[SOURCE_ID] || all['2dhive'] || {};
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
function _fetchText(url, referer) {
  return fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8,application/json;q=0.9',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': referer || SITE + '/'
    },
    timeoutMs: _config().timeoutMs
  }).then(function (response) {
    return _readResponse(response).then(function (body) {
      var status = Number(response && response.status || 0);
      if (status < 200 || status >= 300) {
        var error = new Error('2DHive HTTP ' + status + ' for ' + url);
        error.status = status;
        throw error;
      }
      if (_isChallenge(body)) throw new Error('2DHive: upstream presented a security challenge');
      return String(body || '');
    });
  });
}
function _getText(url, referer, ttlMs) {
  var key = 'page:' + url;
  if (ttlMs) {
    var cached = _cacheGet(key);
    if (cached) return Promise.resolve(cached);
  }
  return _fetchText(url, referer).then(function (body) {
    if (ttlMs) _cachePut(key, body, ttlMs);
    return body;
  });
}
function _getJson(url, referer, ttlMs) {
  var key = 'json:' + url;
  if (ttlMs) {
    var cached = _cacheGet(key);
    if (cached) return Promise.resolve(cached);
  }
  return _fetchText(url, referer).then(function (body) {
    var parsed;
    try { parsed = JSON.parse(body || 'null'); }
    catch (e) { throw new Error('2DHive: invalid JSON response'); }
    if (ttlMs) _cachePut(key, parsed, ttlMs);
    return parsed;
  });
}
function _decode(value) {
  return String(value == null ? '' : value)
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&ndash;/g, '-').replace(/&mdash;/g, '-');
}
function _text(value) {
  return _decode(String(value || '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}
function _malId(value) {
  var match = String(value || '').match(/2dhive:\/\/anime\/(\d+)/i) ||
    String(value || '').match(/[?&]anime=(\d+)/i) ||
    String(value || '').match(/data-mal-id="(\d+)"/i) ||
    String(value || '').match(/^(\d+)$/);
  return match ? match[1] : '';
}
function _result(id, title, cover, episodes) {
  if (!id || !title) return null;
  return {
    id: '2dhive://anime/' + id, url: '2dhive://anime/' + id,
    title: title, name: title,
    cover: cover || null, poster: cover || null,
    type: 'anime', sourceId: SOURCE_ID,
    episodesCount: episodes || null,
    malId: Number(id) || null
  };
}
function _cardRows(html) {
  var out = [], seen = {};
  var re = /<a href="\/anime\?anime=(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    var id = match[1];
    if (seen[id]) continue;
    var block = match[2];
    var img = block.match(/<img[^>]+src="([^"]+)"[^>]*alt="([^"]*)"/i) ||
      block.match(/<img[^>]+alt="([^"]*)"[^>]*src="([^"]+)"/i);
    var title = '', cover = '';
    if (img) {
      if (/^https?:\/\//i.test(img[1])) { cover = img[1]; title = img[2]; }
      else { title = img[1]; cover = img[2]; }
    }
    var item = _result(id, _text(title), cover ? _decode(cover) : '', null);
    if (item) { seen[id] = 1; out.push(item); }
  }
  return out;
}
function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var p = Math.max(1, _int(page, 1, 1, 100));
  if (p > 1) return Promise.resolve([]);
  return _getJson(SITE + '/api/search?q=' + encodeURIComponent(q), SITE + '/', 120000)
    .then(function (j) {
      var out = [], seen = {};
      ((j && j.results) || []).forEach(function (item) {
        if (!item || !item.id) return;
        var row = _result(String(item.id), item.englishTitle || item.title,
          item.imageUrl || item.coverImageUrl || '', item.episodes);
        if (row && !seen[row.id]) {
          seen[row.id] = 1;
          if (item.year) row.year = String(item.year);
          if (typeof item.score === 'number') row.score = Math.round(item.score * 10);
          out.push(row);
        }
      });
      return out;
    })
    .catch(function () { return []; });
}
function popular(opts) {
  return getHome(opts).then(function (rows) {
    return rows.length ? rows[0].items : [];
  });
}
function getHome(opts) {
  return _getText(SITE + '/', SITE + '/', 300000).then(function (html) {
    var items = _cardRows(html);
    return items.length ? [{ title: 'Trending Anime', items: items.slice(0, 40) }] : [];
  }).catch(function () { return []; });
}
function _episodeNumbers(html) {
  var out = [], seen = {};
  var re = /href="\/episode\?anime=\d+(?:&amp;|&)ep_num=(\d+)"/gi;
  var match;
  while ((match = re.exec(String(html || ''))) !== null) {
    var n = Number(match[1]);
    if (n > 0 && !seen[n]) { seen[n] = 1; out.push(n); }
  }
  out.sort(function (a, b) { return a - b; });
  return out;
}
function _episode(malId, number, category) {
  var url = '2dhive://episode/' + malId + '/' + number + '/' + category;
  return {
    id: url, url: url, number: number,
    title: 'Episode ' + number,
    category: category, sourceId: SOURCE_ID, type: 'anime'
  };
}
function getDetail(url, opts) {
  var id = _malId(url);
  if (!id) return Promise.reject(new Error('2DHive: missing MAL id'));
  var cfg = _config();
  return _getText(SITE + '/anime?anime=' + encodeURIComponent(id), SITE + '/', 300000).then(function (html) {
    var title = _text((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) ||
      _text((html.match(/property="og:title" content="([^"]+)"/i) || [])[1]) || id;
    title = title.replace(/\s*Watch\s*$/i, '').trim() || id;
    var cover = _decode((html.match(/property="og:image" content="([^"]+)"/i) || [])[1] || '');
    var description = _decode((html.match(/property="og:description" content="([^"]+)"/i) || [])[1] || '');
    var genres = [], seenGenres = {};
    var gre = /href="\/genre\?genre=([^"]+)"[^>]*>([^<]+)<\/a>/gi;
    var gm;
    while ((gm = gre.exec(html)) !== null) {
      var name = _text(gm[2]);
      if (name && !seenGenres[name]) { seenGenres[name] = 1; genres.push(name); }
    }
    var numbers = _episodeNumbers(html);
    if (!numbers.length) throw new Error('2DHive returned no episodes for this title');
    // The SSR rail only links the first chunk of episodes (24 of One
    // Piece's 1180); the full total is in the page's structured data.
    // Episode playback is addressed by global MAL number, so the missing
    // numbers are synthesized up to that total instead of truncating the
    // show at the rail's first chunk.
    var total = Number((html.match(/"numberOfEpisodes":\s*(\d+)/) || [])[1] || 0) ||
      Number((html.match(/all\s+(\d+)\s+episodes/i) || [])[1] || 0);
    if (total > numbers[numbers.length - 1] && total <= 5000) {
      var have = {};
      numbers.forEach(function (n) { have[n] = 1; });
      for (var missing = 1; missing <= total; missing++) {
        if (!have[missing]) numbers.push(missing);
      }
      numbers.sort(function (a, b) { return a - b; });
    }
    var episodes = [];
    numbers.forEach(function (n) {
      if (cfg.audioMode !== 'dub') episodes.push(_episode(id, n, 'sub'));
      if (cfg.audioMode !== 'sub') episodes.push(_episode(id, n, 'dub'));
    });
    episodes.sort(function (a, b) {
      if (a.number !== b.number) return a.number - b.number;
      return a.category === b.category ? 0 : (a.category === 'sub' ? -1 : 1);
    });
    var item = _result(id, title, cover, numbers.length);
    item.description = description;
    item.genres = genres;
    item.episodes = episodes;
    item.subCount = episodes.filter(function (e) { return e.category === 'sub'; }).length;
    item.dubCount = episodes.filter(function (e) { return e.category === 'dub'; }).length;
    item.episodeCount = episodes.length;
    return item;
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) { return detail.episodes || []; });
}
function _parseEpisode(value) {
  var match = String(value || '').match(/^2dhive:\/\/episode\/(\d+)\/(\d+)\/(sub|dub)$/i);
  if (!match) throw new Error('2DHive: invalid episode URL');
  return { malId: match[1], number: Number(match[2]), category: match[3].toLowerCase() };
}
// ── Pure-JS AES-256-CBC decryption (MegaPlay player payload) ────────────────
function _gmul(a, b) {
  var p = 0;
  for (var i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    var hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p;
}
var _AES = null;
function _aesTables() {
  if (_AES) return _AES;
  var exp = [], log = [], x = 1;
  for (var i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x = _gmul(x, 3);
  }
  var sbox = [], invSbox = [];
  for (var j = 0; j < 256; j++) {
    var inv = j === 0 ? 0 : exp[(255 - log[j]) % 255];
    var s = inv ^ ((inv << 1 | inv >> 7) & 0xff) ^ ((inv << 2 | inv >> 6) & 0xff) ^
      ((inv << 3 | inv >> 5) & 0xff) ^ ((inv << 4 | inv >> 4) & 0xff) ^ 0x63;
    sbox[j] = s & 0xff;
  }
  for (var k = 0; k < 256; k++) invSbox[sbox[k]] = k;
  _AES = { sbox: sbox, invSbox: invSbox };
  return _AES;
}
function _aesKeySchedule(keyBytes) {
  var tables = _aesTables();
  var sbox = tables.sbox;
  var Nk = keyBytes.length / 4;
  var Nr = Nk + 6;
  var words = [];
  var i;
  for (i = 0; i < Nk; i++) {
    words.push([keyBytes[4 * i], keyBytes[4 * i + 1], keyBytes[4 * i + 2], keyBytes[4 * i + 3]]);
  }
  var rcon = 1;
  for (i = Nk; i < 4 * (Nr + 1); i++) {
    var temp = words[i - 1].slice();
    if (i % Nk === 0) {
      temp = [sbox[temp[1]] ^ rcon, sbox[temp[2]], sbox[temp[3]], sbox[temp[0]]];
      rcon = _gmul(rcon, 2);
    } else if (Nk > 6 && i % Nk === 4) {
      temp = [sbox[temp[0]], sbox[temp[1]], sbox[temp[2]], sbox[temp[3]]];
    }
    var prev = words[i - Nk];
    words.push([prev[0] ^ temp[0], prev[1] ^ temp[1], prev[2] ^ temp[2], prev[3] ^ temp[3]]);
  }
  return { words: words, rounds: Nr };
}
function _aesDecryptBlock(block, sched) {
  var tables = _aesTables();
  var invSbox = tables.invSbox;
  var words = sched.words;
  var state = block.slice();
  function addRoundKey(round) {
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) state[4 * c + r] ^= words[4 * round + c][r];
    }
  }
  function invShiftRows() {
    var copy = state.slice();
    for (var r = 0; r < 4; r++) {
      for (var c = 0; c < 4; c++) state[4 * c + r] = copy[4 * ((c - r + 4) % 4) + r];
    }
  }
  function invSubBytes() {
    for (var i = 0; i < 16; i++) state[i] = invSbox[state[i]];
  }
  function invMixColumns() {
    for (var c = 0; c < 4; c++) {
      var i = 4 * c;
      var a0 = state[i], a1 = state[i + 1], a2 = state[i + 2], a3 = state[i + 3];
      state[i] = _gmul(a0, 14) ^ _gmul(a1, 11) ^ _gmul(a2, 13) ^ _gmul(a3, 9);
      state[i + 1] = _gmul(a0, 9) ^ _gmul(a1, 14) ^ _gmul(a2, 11) ^ _gmul(a3, 13);
      state[i + 2] = _gmul(a0, 13) ^ _gmul(a1, 9) ^ _gmul(a2, 14) ^ _gmul(a3, 11);
      state[i + 3] = _gmul(a0, 11) ^ _gmul(a1, 13) ^ _gmul(a2, 9) ^ _gmul(a3, 14);
    }
  }
  addRoundKey(sched.rounds);
  for (var round = sched.rounds - 1; round >= 1; round--) {
    invShiftRows();
    invSubBytes();
    addRoundKey(round);
    invMixColumns();
  }
  invShiftRows();
  invSubBytes();
  addRoundKey(0);
  return state;
}
function _strBytes(text, length) {
  var out = [], i;
  for (i = 0; i < length; i++) out.push(i < text.length ? text.charCodeAt(i) & 0xff : 0);
  return out;
}
function _b64Bytes(b64) {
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
function _aesCbcDecryptStr(b64, keyText, ivText) {
  var data = _b64Bytes(b64);
  var sched = _aesKeySchedule(_strBytes(keyText, 32));
  var iv = _strBytes(ivText, 16);
  var out = [];
  var prev = iv;
  for (var offset = 0; offset + 16 <= data.length; offset += 16) {
    var block = data.slice(offset, offset + 16);
    var plain = _aesDecryptBlock(block, sched);
    for (var i = 0; i < 16; i++) plain[i] ^= prev[i];
    out = out.concat(plain);
    prev = block;
  }
  var pad = out.length ? out[out.length - 1] : 0;
  if (pad > 0 && pad <= 16) out = out.slice(0, out.length - pad);
  var text = '';
  for (var j = 0; j < out.length; j++) text += String.fromCharCode(out[j]);
  return text;
}
var MEGA_AES_KEY = 'i?LMTAx0Q6,:}50U';
var MEGA_AES_IV = "W0;27ToaUpl_P%'c";
function _megaDecrypt(enc) {
  var text = _aesCbcDecryptStr(enc, MEGA_AES_KEY, MEGA_AES_IV);
  return JSON.parse(text);
}
function getVideoSources(episodeUrl, opts) {
  var episode;
  try { episode = _parseEpisode(episodeUrl); }
  catch (e) { return Promise.resolve([]); }
  var embed = 'https://megaplay.buzz/stream/mal/' + encodeURIComponent(episode.malId) + '/' +
    episode.number + '/' + episode.category;
  return _fetchText(embed, SITE + '/episode?anime=' + encodeURIComponent(episode.malId) + '&ep_num=' + episode.number)
    .then(function (html) {
      var dataId = (html.match(/data-id="(\d+)"/) || [])[1] || '';
      if (!dataId) throw new Error('2DHive: MegaPlay embed has no data-id');
      var srcUrl = 'https://megaplay.buzz/stream/getSourcesNew?id=' + encodeURIComponent(dataId) +
        '&type=' + encodeURIComponent(episode.category);
      return fetch(srcUrl, {
        headers: {
          'User-Agent': UA,
          'Accept': 'application/json',
          'Referer': embed,
          'X-Requested-With': 'XMLHttpRequest'
        },
        timeoutMs: _config().timeoutMs
      }).then(function (response) {
        return _readResponse(response).then(function (body) {
          var status = Number(response && response.status || 0);
          if (status < 200 || status >= 300) throw new Error('MegaPlay HTTP ' + status);
          var j;
          try { j = JSON.parse(String(body || 'null')); }
          catch (e) { throw new Error('2DHive: bad MegaPlay payload'); }
          var payload = j;
          if (j && j.enc) payload = _megaDecrypt(j.enc);
          var file = payload && (payload.file || (payload.sources && payload.sources.file));
          if (!file || !/^https:\/\//i.test(file)) throw new Error('2DHive: no playable MegaPlay file');
          var subtitles = [], seen = {};
          ((j && j.tracks) || (payload && payload.tracks) || []).forEach(function (t) {
            if (!t || !t.file || seen[t.file]) return;
            if (t.kind && t.kind !== 'captions' && t.kind !== 'subtitles') return;
            seen[t.file] = 1;
            subtitles.push({
              url: t.file, lang: t.label || 'Sub', label: t.label || 'Sub',
              format: /\.srt(\?|$)/i.test(t.file) ? 'srt' : 'vtt',
              'default': !!t['default']
            });
          });
          var stream = {
            url: file, quality: 'Auto',
            label: '2DHive MegaPlay ' + (episode.category === 'dub' ? 'Dub' : 'Sub'),
            type: 'hls', container: /\.m3u8(\?|$)/i.test(file) ? 'hls' : 'mp4',
            headers: { 'User-Agent': UA, 'Referer': 'https://megaplay.buzz/', 'Origin': 'https://megaplay.buzz' },
            kind: episode.category, audio: episode.category,
            audioLang: episode.category === 'dub' ? 'en' : 'ja',
            subtitles: subtitles, isActive: true
          };
          var intro = (j && j.intro) || (payload && payload.intro);
          var outro = (j && j.outro) || (payload && payload.outro);
          if (intro && typeof intro.end === 'number' && intro.end > 0) stream.intro = intro;
          if (outro && typeof outro.end === 'number' && outro.end > 0) stream.outro = outro;
          return [stream];
        });
      });
    })
    .catch(function (error) {
      console.warn('2DHive playback failed:', String(error && error.message || error));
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
    _parseEpisode: _parseEpisode, _cardRows: _cardRows, _episodeNumbers: _episodeNumbers,
    _malId: _malId, _aesCbcDecryptStr: _aesCbcDecryptStr, _megaDecrypt: _megaDecrypt
  };
}
