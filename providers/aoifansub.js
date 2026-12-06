// AoiFansub — Romanian anime catalogue and multi-host extractor for Zangetsu (aoifansub.ro).
// Supports Vidmoly, VOE, Rumble, Sendvid, Mp4upload, MxDrop/MixDrop, and Streamtape.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'aoifansub';
var VERSION = '1.0.0';
var SITE = 'https://aoifansub.ro';
var LOGO = SITE + '/storage/uploads/logos/6b0f25971f8c4_aoilogo.jpg';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var REQUEST_TIMEOUT_MS = 12000;
var FAST_TIMEOUT_MS = 7000;

function getInfo() {
  return {
    name: 'AoiFansub',
    lang: 'ro',
    baseUrl: SITE,
    logo: LOGO,
    type: 'anime',
    version: VERSION
  };
}

function getSettings() {
  return [];
}

function _timeoutFor(fast) {
  return fast === true ? FAST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

function _origin(url) {
  var m = String(url || '').match(/^(https:\/\/[^/?#]+)/i);
  return m ? m[1] : SITE;
}

function _absUrl(href, base) {
  var raw = String(href || '').trim();
  if (!raw) return '';
  if (/^https:\/\//i.test(raw)) return raw;
  if (/^\/\//.test(raw)) return 'https:' + raw;
  if (!/^https?:\/\//i.test(raw) && !/^[a-z]+:/i.test(raw)) {
    var root = _origin(base || SITE);
    if (raw.charAt(0) === '/') return root + raw;
    return String(base || SITE).replace(/\/+$/, '') + '/' + raw;
  }
  return '';
}

function _htmlText(raw) {
  return String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
      var cp = parseInt(hex, 16);
      return isFinite(cp) ? String.fromCharCode(cp) : '';
    })
    .replace(/&#(\d+);/g, function (_, dec) {
      var cp = parseInt(dec, 10);
      return isFinite(cp) ? String.fromCharCode(cp) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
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

function _raceTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof Promise === 'undefined' || !Promise.race) {
    return promise;
  }
  var timer = null;
  var deadline = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      reject(new Error('AoiFansub timeout: ' + label));
    }, ms);
  });
  return Promise.race([promise, deadline]).then(
    function (val) {
      try { if (timer != null && typeof clearTimeout === 'function') clearTimeout(timer); } catch (e) {}
      return val;
    },
    function (err) {
      try { if (timer != null && typeof clearTimeout === 'function') clearTimeout(timer); } catch (e) {}
      throw err;
    }
  );
}

function _fetchText(url, referer, timeoutMs, accept) {
  var target = _absUrl(url, SITE);
  if (!/^https:\/\//i.test(target)) {
    return Promise.reject(new Error('AoiFansub requires HTTPS URL: ' + url));
  }
  var ms = timeoutMs || REQUEST_TIMEOUT_MS;
  var hdrs = {
    'User-Agent': UA,
    'Accept': accept || 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
    'Accept-Language': 'ro-RO,ro;q=0.9,en-US;q=0.7,en;q=0.6',
    'Referer': _absUrl(referer, SITE) || (SITE + '/')
  };
  var req = fetch(target, { headers: hdrs, timeoutMs: ms }).then(function (res) {
    var status = Number(res && (res.status || res.statusCode) || 0);
    if (status < 200 || status >= 400) {
      throw new Error('AoiFansub HTTP ' + status + ' for ' + target);
    }
    return _readResponse(res).then(function (body) {
      return {
        status: status,
        url: _absUrl(res && res.url, target) || target,
        body: String(body || '')
      };
    });
  });
  return _raceTimeout(req, ms + 500, target);
}

function _extractSlug(input) {
  var s = String(input || '').trim();
  if (!s) return '';
  s = s.replace(/^aoifansub:\/\/(?:anime|episode)\//i, '');
  var m = s.match(/\/anime\/([a-z0-9-]+)(?:\/episode-[^/?#]+)?(?:[?#].*)?$/i);
  if (m) return m[1];
  if (/^https?:\/\//i.test(s) || /\//.test(s)) return '';
  return /^[a-z0-9][a-z0-9-]*$/i.test(s) ? s : '';
}

function _detailUrl(slugOrUrl) {
  var slug = _extractSlug(slugOrUrl);
  return slug ? (SITE + '/anime/' + encodeURIComponent(slug)) : '';
}

function _parseEpisodeRef(input) {
  var s = String(input || '').trim();
  if (!s) return null;
  var m = s.match(/(?:aoifansub:\/\/|\/anime\/)([a-z0-9-]+)\/episode-([0-9]+(?:\.[0-9]+)?)/i);
  if (m) {
    return {
      slug: m[1],
      number: m[2],
      url: SITE + '/anime/' + encodeURIComponent(m[1]) + '/episode-' + m[2]
    };
  }
  return null;
}

function _malIdFromSlug(slug) {
  var m = String(slug || '').match(/-(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

function _yearFromText(text) {
  var m = String(text || '').match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : null;
}

function _parseCards(html, options) {
  options = options || {};
  var limit = options.limit || 48;
  var allowEpisodeLinks = !!options.allowEpisodeLinks;
  var out = [];
  var seen = {};
  var re = /<a\b[^>]*href="([^"]*\/anime\/([a-z0-9-]+)(\/episode-[^"?#]+)?(?:\?[^"]*)?)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(String(html || ''))) !== null) {
    if (!allowEpisodeLinks && m[3]) continue;
    var slug = m[2];
    if (!slug || seen[slug]) continue;
    var inner = m[4] || '';
    var imgMatch = inner.match(/<img\b[^>]*>/i);
    if (!imgMatch) continue;
    var imgTag = imgMatch[0];
    var srcMatch = imgTag.match(/\bsrc="([^"]+)"/i) || imgTag.match(/\bdata-src="([^"]+)"/i);
    var altMatch = imgTag.match(/\balt="([^"]*)"/i);
    var title = altMatch ? _htmlText(altMatch[1]) : '';
    if (!title) {
      var hMatch = inner.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);
      title = hMatch ? _htmlText(hMatch[1]) : '';
    }
    if (!title) continue;
    var cover = srcMatch ? _absUrl(srcMatch[1], SITE) : null;
    if (!cover) continue;
    seen[slug] = 1;
    out.push({
      id: slug,
      title: title,
      cover: cover,
      url: SITE + '/anime/' + slug,
      type: 'anime',
      sourceId: SOURCE_ID,
      malId: _malIdFromSlug(slug)
    });
    if (out.length >= limit) break;
  }
  return out;
}

function _sliceBetween(html, startMarker, endMarkers) {
  var s = String(html || '');
  var start = s.indexOf(startMarker);
  if (start < 0) return '';
  var sub = s.slice(start + startMarker.length);
  var cut = sub.length;
  for (var i = 0; i < endMarkers.length; i++) {
    var idx = sub.indexOf(endMarkers[i]);
    if (idx >= 0 && idx < cut) cut = idx;
  }
  return sub.slice(0, cut);
}

function getHome(opts) {
  return _fetchText(SITE + '/', SITE + '/', REQUEST_TIMEOUT_MS)
    .then(function (res) {
      var html = res.body;
      var sections = [];

      var popSeg = _sliceBetween(html, '>Popular</h2>', ['>New Series</h2>', '>Airing Today']);
      var popFirstTab = _sliceBetween(popSeg, 'id="rail-popular-week"', ['id="rail-popular-all"']) || popSeg;
      var popItems = _parseCards(popFirstTab, { limit: 24 });
      if (popItems.length) sections.push({ title: 'Popular', items: popItems });

      var newSeriesSeg = _sliceBetween(html, '>New Series</h2>', ['>Airing Today', '<footer']);
      var newSeriesItems = _parseCards(newSeriesSeg, { limit: 24 });
      if (newSeriesItems.length) sections.push({ title: 'New Series', items: newSeriesItems });

      var newEpSeg = _sliceBetween(html, '>New Episodes</h2>', ['>Popular</h2>', '>New Series</h2>']);
      var newEpItems = _parseCards(newEpSeg, { limit: 24, allowEpisodeLinks: true });
      if (newEpItems.length) sections.push({ title: 'New Episodes', items: newEpItems });

      if (sections.length) return sections;
      return popular(opts).then(function (items) {
        return items.length ? [{ title: 'Popular', items: items }] : [];
      });
    })
    .catch(function () { return []; });
}

function popular(opts) {
  var page = Math.max(1, parseInt(opts && opts.page, 10) || 1);
  var url = SITE + '/trending-anime' + (page > 1 ? '?page=' + page : '');
  return _fetchText(url, SITE + '/', REQUEST_TIMEOUT_MS)
    .then(function (res) {
      var main = _sliceBetween(res.body, '<main', ['</main>']) || res.body;
      return _parseCards(main, { limit: 36 });
    })
    .catch(function () { return []; });
}

function _searchJson(query) {
  var url = SITE + '/search?q=' + encodeURIComponent(query);
  return _fetchText(url, SITE + '/', REQUEST_TIMEOUT_MS, 'application/json,*/*;q=0.8')
    .then(function (res) {
      var data;
      try { data = JSON.parse(res.body || 'null'); } catch (e) { data = null; }
      var rows = Array.isArray(data && data.results) ? data.results : [];
      var out = [], seen = {};
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var slug = _extractSlug(r && r.url);
        var title = _htmlText(r && r.title);
        if (!slug || !title || seen[slug]) continue;
        seen[slug] = 1;
        out.push({
          id: slug,
          title: title,
          cover: _absUrl(r.image, SITE) || null,
          url: SITE + '/anime/' + slug,
          type: 'anime',
          sourceId: SOURCE_ID,
          year: _yearFromText(r.year),
          malId: _malIdFromSlug(slug)
        });
      }
      return out;
    })
    .catch(function () { return []; });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var pageNum = Math.max(1, parseInt(page, 10) || 1);
  var catalogUrl = SITE + '/anime?q=' + encodeURIComponent(q)
    + (pageNum > 1 ? '&page=' + pageNum : '');
  return _fetchText(catalogUrl, SITE + '/', REQUEST_TIMEOUT_MS)
    .then(function (res) {
      var main = _sliceBetween(res.body, '<main', ['</main>']) || res.body;
      var items = _parseCards(main, { limit: 48 });
      if (items.length || pageNum > 1) return items;
      return _searchJson(q);
    })
    .catch(function () {
      return pageNum === 1 ? _searchJson(q) : [];
    });
}

function _parseEpisodes(html, slug) {
  var epSeg = _sliceBetween(html, '>Episodes</h2>', ['>Comments</h2>', '>Reviews</h2>', '>Because you watched']);
  if (!epSeg) return [];
  var out = [];
  var seen = {};
  var re = /<a\b[^>]*href="([^"]*\/anime\/[^"]+\/episode-([0-9]+(?:\.[0-9]+)?)(?:\?[^"]*)?)"[^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(epSeg)) !== null) {
    var epUrl = _absUrl(m[1], SITE);
    var num = parseFloat(m[2]);
    if (!epUrl || !isFinite(num) || seen[num]) continue;
    seen[num] = 1;
    var block = m[3] || '';
    var imgMatch = block.match(/<img\b[^>]*\bsrc="([^"]+)"/i);
    var subMatch = block.match(/<p[^>]*class="[^"]*truncate[^"]*text-slate-400[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    var epName = subMatch ? _htmlText(subMatch[1]) : '';
    var title = epName || ('Episode ' + m[2]);
    out.push({
      id: slug + '/episode-' + m[2],
      title: title,
      number: num,
      url: epUrl,
      thumbnail: imgMatch ? _absUrl(imgMatch[1], SITE) : null
    });
  }
  out.sort(function (a, b) { return a.number - b.number; });
  return out;
}

function getDetail(url, opts) {
  var slug = _extractSlug(url);
  if (!slug) return Promise.resolve(null);
  var pageUrl = SITE + '/anime/' + encodeURIComponent(slug);
  return _fetchText(pageUrl, SITE + '/', REQUEST_TIMEOUT_MS)
    .then(function (res) {
      var html = res.body;
      var main = _sliceBetween(html, '<main', ['>Comments</h2>', '</main>']) || html;
      var hero = _sliceBetween(main, '<div class="relative mb-8', ['>Synopsis</h2>', '>Episodes</h2>']) || main;

      var h2Match = hero.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i);
      var title = h2Match
        ? _htmlText(h2Match[1].replace(/<span\b[^>]*>[\s\S]*?<\/span>/gi, ' '))
        : slug;
      if (!title) title = slug;

      var h3Match = hero.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
      var altMeta = hero.match(/<strong[^>]*>Alternative Title:<\/strong>\s*([^<]+)/i);
      var englishTitle = _htmlText(h3Match ? h3Match[1] : (altMeta ? altMeta[1] : '')) || null;

      var coverMatch = hero.match(/<img\b[^>]*\bsrc="([^"]+)"/i);
      var cover = coverMatch ? _absUrl(coverMatch[1], SITE) : null;

      var bannerMatch = hero.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
      var banner = bannerMatch ? _absUrl(bannerMatch[1], SITE) : null;

      var synSeg = _sliceBetween(main, '>Synopsis</h2>', ['>Episodes</h2>', '>Comments</h2>']);
      var synMatch = synSeg.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
      var description = synMatch ? _htmlText(synMatch[1]) : null;

      var genres = [], genreSeen = {};
      var genreRe = /<a\b[^>]*href="[^"]*\/genre\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi, gm;
      while ((gm = genreRe.exec(hero)) !== null) {
        var g = _htmlText(gm[1]);
        if (g && !genreSeen[g]) { genreSeen[g] = 1; genres.push(g); }
      }

      var releaseMatch = hero.match(/<strong[^>]*>Release Date:<\/strong>\s*([^<]+)/i);
      var year = _yearFromText(releaseMatch ? releaseMatch[1] : '');

      var snapMal = html.match(/animeMalId(?:&quot;|")\s*:\s*(?:&quot;|")(\d+)(?:&quot;|")/);
      var malId = snapMal ? parseInt(snapMal[1], 10) : _malIdFromSlug(slug);
      if (!isFinite(malId) || malId <= 0) malId = null;

      var episodes = _parseEpisodes(main, slug);
      var totalMatch = hero.match(/<strong[^>]*>Total Episodes:<\/strong>\s*(\d+)/i);
      var totalEps = totalMatch ? parseInt(totalMatch[1], 10) : 0;
      var status = />ONGOING<\/span>/i.test(hero)
        ? 'ongoing'
        : (totalEps > 0 && episodes.length >= totalEps ? 'completed' : 'unknown');

      return {
        id: slug,
        title: title,
        englishTitle: englishTitle,
        cover: cover,
        banner: banner,
        url: pageUrl,
        description: description,
        status: status,
        genres: genres,
        studios: [],
        episodes: episodes,
        year: year,
        type: 'anime',
        sourceId: SOURCE_ID,
        subCount: episodes.length,
        dubCount: 0,
        malId: malId
      };
    })
    .catch(function () { return null; });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (detail) {
    return (detail && Array.isArray(detail.episodes)) ? detail.episodes : [];
  });
}

// ── Shared JS unpacking & byte decoding (works without host globals) ──────────

var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function _b64Bytes(input) {
  var text = String(input || '').replace(/[^A-Za-z0-9+/]/g, '');
  var out = [];
  for (var i = 0; i < text.length; i += 4) {
    var e1 = B64.indexOf(text.charAt(i));
    var e2 = B64.indexOf(text.charAt(i + 1));
    var e3 = B64.indexOf(text.charAt(i + 2));
    var e4 = B64.indexOf(text.charAt(i + 3));
    if (e1 < 0 || e2 < 0) break;
    out.push((e1 << 2) | (e2 >> 4));
    if (e3 >= 0) out.push(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 >= 0) out.push(((e3 & 3) << 6) | e4);
  }
  return out;
}

function _bytesToLatin1(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i] & 255);
  return out;
}

function _bytesToUtf8(bytes) {
  var pct = '';
  for (var i = 0; i < bytes.length; i++) {
    pct += '%' + ('0' + (bytes[i] & 255).toString(16)).slice(-2);
  }
  try { return decodeURIComponent(pct); }
  catch (e) { return _bytesToLatin1(bytes); }
}

function _unpackOne(packedSource) {
  if (typeof unpackJs === 'function') {
    var hostUnpacked = unpackJs(packedSource);
    if (hostUnpacked && hostUnpacked !== packedSource) return hostUnpacked;
  }
  var m = String(packedSource || '').match(
    /\}\('((?:[^'\\]|\\.)*)',\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:[^'\\]|\\.)*)'\.split\('\|'\)/
  );
  if (!m) return String(packedSource || '');
  var payload = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  var radix = parseInt(m[2], 10);
  if (!(radix >= 2 && radix <= 62)) radix = 62;
  var dict = m[4].replace(/\\'/g, "'").split('|');
  function unbase(tok) {
    var n = 0;
    for (var i = 0; i < tok.length; i++) {
      var c = tok.charCodeAt(i);
      var d = c <= 57 ? c - 48 : (c >= 97 ? c - 87 : c - 29);
      if (d < 0 || d >= radix) return -1;
      n = n * radix + d;
    }
    return n;
  }
  return payload.replace(/[0-9A-Za-z]+/g, function (k) {
    var idx = unbase(k);
    return (idx >= 0 && idx < dict.length && dict[idx] !== '') ? dict[idx] : k;
  });
}

function _unpackAll(html) {
  var text = String(html || '');
  var out = [text];
  var re = /eval\s*\(\s*function\s*\(p,a,c,k,e,[dr]\)\s*\{[\s\S]*?\.split\('\|'\),0,\{\}\)\)/g;
  var m;
  while ((m = re.exec(text)) !== null) {
    out.push(_unpackOne(m[0]));
  }
  return out.join('\n');
}

function _extractJsonObjectAfter(text, keyPattern) {
  var m = String(text || '').match(keyPattern);
  if (!m) return null;
  var start = m.index + m[0].length;
  while (start < text.length && /\s/.test(text.charAt(start))) start++;
  if (text.charAt(start) !== '{') return null;
  var depth = 0, inStr = false, esc = false;
  for (var i = start; i < text.length; i++) {
    var ch = text.charAt(i);
    if (inStr) {
      if (esc) { esc = false; }
      else if (ch === '\\') { esc = true; }
      else if (ch === '"') { inStr = false; }
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); }
        catch (e) { return null; }
      }
    }
  }
  return null;
}

// ── Subtitle helpers ──────────────────────────────────────────────────────────

function _subLang(raw) {
  var s = String(raw || '').trim().toLowerCase();
  if (!s) return 'ro';
  if (/^(ro|rum|ron)\b|rom[aâ]n|romanian/i.test(s)) return 'ro';
  if (/^(en|eng)\b|english|englez/i.test(s)) return 'en';
  if (/^(ja|jpn)\b|japanese/i.test(s)) return 'ja';
  if (/^(es|spa)\b|spanish|espa/i.test(s)) return 'es';
  if (/^(fr|fra|fre)\b|french/i.test(s)) return 'fr';
  if (/^(de|deu|ger)\b|german/i.test(s)) return 'de';
  if (/^(it|ita)\b|italian/i.test(s)) return 'it';
  if (/^(pt|por)\b|portuguese/i.test(s)) return 'pt';
  if (/^(ru|rus)\b|russian/i.test(s)) return 'ru';
  if (/^[a-z]{2,3}(?:-[a-z]{2})?$/i.test(s)) return s.split('-')[0];
  return 'und';
}

function _subFormat(url) {
  var u = String(url || '').toLowerCase();
  if (/\.ass(?:[?#]|$)/.test(u)) return 'ass';
  if (/\.ssa(?:[?#]|$)/.test(u)) return 'ssa';
  if (/\.srt(?:[?#]|$)/.test(u)) return 'srt';
  return 'vtt';
}

function _addSubtitle(list, seen, rawUrl, langHint, labelHint, base) {
  var abs = _absUrl(String(rawUrl || '').replace(/\\\//g, '/'), base || SITE);
  if (!abs || !/^https:\/\//i.test(abs) || seen[abs]) return;
  if (!/\.(?:vtt|srt|ass|ssa)(?:[?#]|$)/i.test(abs) && /thumbnails?|slides/i.test(abs)) return;
  seen[abs] = 1;
  var label = _htmlText(labelHint) || '';
  var lang = _subLang(langHint || label);
  if (!label) label = lang === 'ro' ? 'Română' : lang.toUpperCase();
  list.push({
    url: abs,
    lang: lang,
    label: label,
    format: _subFormat(abs),
    'default': lang === 'ro'
  });
}

function _parseHtmlTracks(html, base) {
  var out = [], seen = {};
  var re = /<track\b([^>]*)>/gi, m;
  while ((m = re.exec(String(html || ''))) !== null) {
    var attrs = m[1] || '';
    var kind = (attrs.match(/\bkind\s*=\s*["']([^"']+)["']/i) || [])[1] || 'subtitles';
    if (!/captions|subtitles/i.test(kind)) continue;
    var src = (attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!src) continue;
    var srclang = (attrs.match(/\bsrclang\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    var label = (attrs.match(/\blabel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    _addSubtitle(out, seen, src, srclang, label, base);
  }
  return out;
}

function _mergeSubtitles(a, b) {
  var out = [], seen = {};
  (a || []).concat(b || []).forEach(function (sub) {
    if (!sub || !sub.url || seen[sub.url]) return;
    seen[sub.url] = 1;
    out.push(sub);
  });
  return out;
}

function _streamEntry(opts) {
  var url = _absUrl(opts.url, opts.base || SITE);
  if (!/^https:\/\//i.test(url)) return null;
  var container = opts.container || (/\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'mp4');
  return {
    url: url,
    quality: opts.quality || 'Auto',
    label: opts.label || 'Server',
    container: container,
    kind: 'sub',
    headers: opts.headers || { 'User-Agent': UA },
    subtitles: opts.subtitles || []
  };
}

// ── Host Extractors ───────────────────────────────────────────────────────────

function _extractVidmoly(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var expanded = _unpackAll(res.body);
      var m = expanded.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)['"]/i)
        || expanded.match(/file\s*:\s*['"](https:\/\/[^'"]+\.(?:m3u8|mp4)[^'"]*)['"]/i);
      if (!m) return [];
      var subs = _parseHtmlTracks(expanded, res.url);
      var subSeen = {};
      subs.forEach(function (s) { subSeen[s.url] = 1; });
      var trackRe = /\{\s*file\s*:\s*['"]([^'"]+)['"][^}]*kind\s*:\s*['"](captions|subtitles)['"][^}]*\}/gi, tm;
      while ((tm = trackRe.exec(expanded)) !== null) {
        var lbl = (tm[0].match(/label\s*:\s*['"]([^'"]+)['"]/i) || [])[1] || '';
        _addSubtitle(subs, subSeen, tm[1], lbl, lbl, res.url);
      }
      var stream = _streamEntry({
        url: m[1].replace(/\\\//g, '/'),
        label: 'Vidmoly',
        container: /\.mp4(?:[?#]|$)/i.test(m[1]) ? 'mp4' : 'hls',
        headers: { 'Referer': _origin(res.url) + '/', 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _rot13(value) {
  return String(value || '').replace(/[a-zA-Z]/g, function (c) {
    var base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
  });
}

function _voeConfig(html) {
  var m = String(html || '').match(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  var encoded;
  try {
    var arr = JSON.parse(m[1]);
    encoded = Array.isArray(arr) ? arr[0] : null;
  } catch (e) { return null; }
  if (typeof encoded !== 'string' || !encoded) return null;
  var decoded = _rot13(encoded);
  ['@$', '^^', '~@', '%?', '*~', '!!', '#&'].forEach(function (junk) {
    decoded = decoded.split(junk).join('');
  });
  var shifted = _bytesToLatin1(_b64Bytes(decoded)).split('').map(function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 3);
  }).join('').split('').reverse().join('');
  try {
    var jsonText = _bytesToUtf8(_b64Bytes(shifted)).replace(/\u0000+$/, '').trim();
    var cfg = JSON.parse(jsonText);
    return cfg && typeof cfg === 'object' ? cfg : null;
  } catch (e) { return null; }
}

function _voeRedirectUrl(html, base) {
  var m = String(html || '').match(/window\.location\.href\s*=\s*['"](https:\/\/[^'"]+)['"]/i);
  return m ? _absUrl(m[1], base) : '';
}

function _extractVoe(embedUrl, timeoutMs, pageSubs) {
  function parseVoePage(html, pageUrl) {
    var cfg = _voeConfig(html);
    var src = cfg && (cfg.source || cfg.fallback);
    if (!src) {
      var mHls = String(html || '').match(/['"]hls['"]\s*:\s*['"]([^'"]+)['"]/i);
      if (mHls) src = /^https:\/\//i.test(mHls[1]) ? mHls[1] : _bytesToUtf8(_b64Bytes(mHls[1]));
    }
    if (!src) return [];
    var subs = _parseHtmlTracks(html, pageUrl);
    var subSeen = {};
    subs.forEach(function (s) { subSeen[s.url] = 1; });
    var rawCaps = (cfg && Array.isArray(cfg.captions) ? cfg.captions : [])
      .concat(cfg && Array.isArray(cfg.tracks) ? cfg.tracks : [])
      .concat(cfg && Array.isArray(cfg.subtitles) ? cfg.subtitles : []);
    rawCaps.forEach(function (c) {
      if (!c) return;
      var u = c.file || c.src || c.url;
      if (u) _addSubtitle(subs, subSeen, u, c.lang || c.srclang || c.label, c.label || c.title, pageUrl);
    });
    var stream = _streamEntry({
      url: String(src).replace(/\\\//g, '/'),
      label: 'VOE',
      container: /\.mp4(?:[?#]|$)/i.test(String(src)) ? 'mp4' : 'hls',
      headers: { 'Referer': pageUrl, 'Origin': _origin(pageUrl), 'User-Agent': UA },
      subtitles: _mergeSubtitles(subs, pageSubs)
    });
    return stream ? [stream] : [];
  }

  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var direct = parseVoePage(res.body, res.url);
      if (direct.length) return direct;
      var nextUrl = _voeRedirectUrl(res.body, res.url);
      if (!nextUrl) return [];
      return _fetchText(nextUrl, res.url, timeoutMs).then(function (res2) {
        return parseVoePage(res2.body, res2.url);
      });
    })
    .catch(function () { return []; });
}

function _extractRumble(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var html = res.body;
      var hlsMatch = html.match(/"hls"\s*:\s*\{\s*(?:"auto"\s*:\s*\{\s*)?"url"\s*:\s*"([^"]+)"/i);
      var streamUrl = hlsMatch ? hlsMatch[1].replace(/\\\//g, '/') : '';
      var quality = 'Auto';
      var container = 'hls';
      if (!streamUrl) {
        var mp4Re = /"(\d{3,4})"\s*:\s*\{\s*"url"\s*:\s*"([^"]+\.mp4[^"]*)"/gi;
        var mm, bestH = 0;
        while ((mm = mp4Re.exec(html)) !== null) {
          var h = parseInt(mm[1], 10);
          if (h > bestH) {
            bestH = h;
            streamUrl = mm[2].replace(/\\\//g, '/');
            quality = h + 'p';
            container = 'mp4';
          }
        }
      }
      if (!streamUrl) return [];
      var subs = _parseHtmlTracks(html, res.url);
      var subSeen = {};
      subs.forEach(function (s) { subSeen[s.url] = 1; });
      var ccObj = _extractJsonObjectAfter(html, /"cc"\s*:\s*/i);
      if (ccObj && typeof ccObj === 'object') {
        Object.keys(ccObj).forEach(function (langKey) {
          var entry = ccObj[langKey];
          var u = entry && (entry.path || entry.url || entry.src);
          if (u) _addSubtitle(subs, subSeen, u, langKey, entry.language || langKey, res.url);
        });
      }
      var stream = _streamEntry({
        url: streamUrl,
        quality: quality,
        label: 'Rumble',
        container: container,
        headers: { 'Referer': 'https://rumble.com/', 'Origin': 'https://rumble.com', 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _extractSendvid(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var html = res.body;
      var m = html.match(/<source\b[^>]*\bsrc="([^"]+)"[^>]*>/i)
        || html.match(/var\s+video_source\s*=\s*["']([^"']+)["']/i);
      if (!m) return [];
      var mediaUrl = _absUrl(m[1].replace(/\\\//g, '/'), res.url);
      if (!mediaUrl) return [];
      var subs = _parseHtmlTracks(html, res.url);
      var stream = _streamEntry({
        url: mediaUrl,
        label: 'Sendvid',
        container: /\.m3u8(?:[?#]|$)/i.test(mediaUrl) ? 'hls' : 'mp4',
        headers: { 'Referer': 'https://sendvid.com/', 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _extractMp4upload(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var expanded = _unpackAll(res.body);
      var m = expanded.match(/<video\b[^>]*\bsrc="([^"]+)"/i)
        || expanded.match(/player\.src\(["']([^"']+)["']\)/i)
        || expanded.match(/src\s*:\s*["'](https:\/\/[^"']+\.mp4[^"']*)["']/i);
      if (!m) return [];
      var hMatch = expanded.match(/[^A-Za-z0-9]HEIGHT=(\d+)/i);
      var subs = _parseHtmlTracks(expanded, res.url);
      var stream = _streamEntry({
        url: m[1].replace(/\\\//g, '/'),
        quality: hMatch ? (hMatch[1] + 'p') : 'Auto',
        label: 'Mp4upload',
        container: 'mp4',
        headers: { 'Referer': 'https://www.mp4upload.com/', 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _extractMixdrop(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var expanded = _unpackAll(res.body);
      var wMatch = expanded.match(/MDCore\.wurl\s*=\s*["']([^"']+)["']/i);
      if (!wMatch || !wMatch[1].trim()) return [];
      var subs = _parseHtmlTracks(expanded, res.url);
      var subSeen = {};
      subs.forEach(function (s) { subSeen[s.url] = 1; });
      var rMatch = expanded.match(/MDCore\.remotesub\s*=\s*["']([^"']+)["']/i);
      if (rMatch && rMatch[1].trim()) {
        _addSubtitle(subs, subSeen, rMatch[1].trim(), 'ro', 'Română', res.url);
      }
      var stream = _streamEntry({
        url: wMatch[1].trim(),
        base: res.url,
        label: 'MxDrop',
        container: 'mp4',
        headers: { 'Referer': res.url, 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _extractStreamtape(embedUrl, timeoutMs, pageSubs) {
  return _fetchText(embedUrl, SITE + '/', timeoutMs)
    .then(function (res) {
      var html = res.body;
      var m = html.match(
        /getElementById\(['"](?:no)?robotlink['"]\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)((?:\.substring\(\d+\))+)/i
      );
      if (!m) return [];
      var tail = m[2];
      var subRe = /\.substring\((\d+)\)/g, sm;
      while ((sm = subRe.exec(m[3])) !== null) {
        tail = tail.substring(parseInt(sm[1], 10));
      }
      var rawUrl = m[1] + tail;
      if (!rawUrl) return [];
      var fullUrl = _absUrl(rawUrl, res.url);
      if (!fullUrl) return [];
      if (fullUrl.indexOf('stream=1') < 0) {
        fullUrl += (fullUrl.indexOf('?') >= 0 ? '&' : '?') + 'stream=1';
      }
      var subs = _parseHtmlTracks(html, res.url);
      var stream = _streamEntry({
        url: fullUrl,
        label: 'Streamtape',
        container: 'mp4',
        headers: { 'Referer': _origin(res.url) + '/', 'User-Agent': UA },
        subtitles: _mergeSubtitles(subs, pageSubs)
      });
      return stream ? [stream] : [];
    })
    .catch(function () { return []; });
}

function _resolveEmbed(embed, timeoutMs, pageSubs) {
  var rawUrl = typeof embed === 'string' ? embed : (embed && embed.url);
  var hint = typeof embed === 'object' && embed ? String(embed.hint || '') : '';
  var url = _absUrl(rawUrl, SITE);
  if (!/^https:\/\//i.test(url)) return Promise.resolve([]);
  var hostMatch = url.match(/^https:\/\/([^/?#]+)/i);
  var host = hostMatch ? hostMatch[1].toLowerCase() : '';
  if (/abyssplayer\.|abysscdn\./i.test(host)) return Promise.resolve([]);
  if (/vidmoly\./i.test(host) || /\bvidmoly\b/i.test(hint)) return _extractVidmoly(url, timeoutMs, pageSubs);
  if (/(?:^|\.)(?:voe\.|loritrainingstate\.)/i.test(host) || /\bvoe\b/i.test(hint)) return _extractVoe(url, timeoutMs, pageSubs);
  if (/(?:^|\.)rumble\.com$/i.test(host) || /\brumble\b/i.test(hint)) return _extractRumble(url, timeoutMs, pageSubs);
  if (/(?:^|\.)sendvid\.com$/i.test(host) || /\bsendvid\b/i.test(hint)) return _extractSendvid(url, timeoutMs, pageSubs);
  if (/mp4upload\./i.test(host) || /\bmp4upload\b/i.test(hint)) return _extractMp4upload(url, timeoutMs, pageSubs);
  if (/(?:^|\.)(?:mxdrop\.|mixdrop\.)/i.test(host) || /\b(?:mxdrop|mixdrop)\b/i.test(hint)) return _extractMixdrop(url, timeoutMs, pageSubs);
  if (/(?:^|\.)(?:streamtape\.|shavetape\.)/i.test(host) || /\bstreamtape\b/i.test(hint)) return _extractStreamtape(url, timeoutMs, pageSubs);
  return Promise.resolve([]);
}

function _collectEmbeds(html) {
  var embeds = [];
  var seen = {};
  function add(raw, hint) {
    var u = _absUrl(String(raw || '').replace(/&amp;/g, '&'), SITE);
    if (!u || seen[u]) return;
    seen[u] = 1;
    embeds.push({ url: u, hint: _htmlText(hint || '') });
  }
  var btnRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi, bm;
  while ((bm = btnRe.exec(String(html || ''))) !== null) {
    var dsMatch = bm[1].match(/\bdata-src="([^"]+)"/i);
    if (!dsMatch) continue;
    var titleHint = (bm[1].match(/\btitle="([^"]+)"/i) || [])[1] || '';
    add(dsMatch[1], titleHint + ' ' + bm[2]);
  }
  var bareRe = /\bdata-src="([^"]+)"/gi, am;
  while ((am = bareRe.exec(String(html || ''))) !== null) add(am[1], '');
  var ifrRe = /<iframe\b([^>]*)>/gi, im;
  while ((im = ifrRe.exec(String(html || ''))) !== null) {
    if (!/\bid=["']video-iframe["']/i.test(im[1])) continue;
    var srcMatch = im[1].match(/\bsrc=["']([^"']+)["']/i);
    if (srcMatch) add(srcMatch[1], '');
  }
  return embeds;
}

function getVideoSources(episodeUrl, fast) {
  var ref = _parseEpisodeRef(episodeUrl);
  if (!ref) return Promise.resolve([]);
  var timeoutMs = _timeoutFor(fast);
  var seriesUrl = SITE + '/anime/' + encodeURIComponent(ref.slug);
  return _fetchText(ref.url, seriesUrl, timeoutMs)
    .then(function (res) {
      var embeds = _collectEmbeds(res.body);
      if (!embeds.length) return [];
      var pageSubs = _parseHtmlTracks(res.body, res.url);
      return Promise.all(embeds.map(function (u) {
        return _resolveEmbed(u, timeoutMs, pageSubs);
      })).then(function (groups) {
        var out = [], seen = {};
        groups.forEach(function (list) {
          (Array.isArray(list) ? list : []).forEach(function (stream) {
            if (!stream || !stream.url || seen[stream.url]) return;
            seen[stream.url] = 1;
            out.push(stream);
          });
        });
        return out;
      });
    })
    .catch(function () { return []; });
}

function getStreams(id, opts) {
  return getVideoSources(id, opts);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    version: VERSION,
    getInfo: getInfo,
    getSettings: getSettings,
    getHome: getHome,
    popular: popular,
    search: search,
    getDetail: getDetail,
    getEpisodes: getEpisodes,
    getVideoSources: getVideoSources,
    getStreams: getStreams,
    _extractSlug: _extractSlug,
    _parseEpisodeRef: _parseEpisodeRef,
    _parseCards: _parseCards,
    _parseEpisodes: _parseEpisodes,
    _collectEmbeds: _collectEmbeds,
    _voeConfig: _voeConfig,
    _unpackAll: _unpackAll,
    _subLang: _subLang
  };
}
