const SITE = 'https://archiviumbar.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function abs(u) {
  if (!u) return undefined;
  const s = String(u).trim();
  if (!s || /^data:/i.test(s)) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return 'https:' + s;
  return SITE + (s.startsWith('/') ? '' : '/') + s;
}

function pickImg(img) {
  const srcset = (img.attr('data-srcset') || img.attr('srcset') || '').trim();
  if (srcset) {
    const entries = srcset
      .split(',')
      .map((part) => {
        const m = /^\s*(\S+)(?:\s+(\d+)w)?/.exec(part);
        return m ? { url: abs(m[1]), w: m[2] ? +m[2] : 9999 } : null;
      })
      .filter((x) => x && x.url)
      .sort((a, b) => a.w - b.w);
    const medium = entries.find((e) => e.w >= 180 && e.w <= 450) || entries[0];
    if (medium) return medium.url;
  }
  return abs(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src'));
}

function slugOf(href) {
  const m = /\/manga\/([^/?#]+)/i.exec(href || '');
  return m ? decodeURIComponent(m[1]) : null;
}

function parseStatus(text) {
  const s = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/en curso|en emision|ongoing|publicandose/.test(s)) return 'ONGOING';
  if (/finalizado|completado|completed|terminado/.test(s)) return 'COMPLETED';
  if (/pausa|hiatus|en espera/.test(s)) return 'HIATUS';
  if (/cancelado|cancelled|dropped/.test(s)) return 'CANCELLED';
  return 'UNKNOWN';
}

function parseChapterNumber(name, slug) {
  const m = /(?:cap(?:itulo)?|ch(?:apter)?|ep(?:isodio)?|#|num(?:ero)?)\s*[-._:\s]*(\d+(?:\.\d+)?)/i.exec(name || '') || /(\d+(?:\.\d+)?)/.exec(name || '') || /(\d+(?:\.\d+)?)/.exec(slug || '');
  return m ? parseFloat(m[1]) : 0;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({ rateLimit: { requestsPerSecond: 3 } });
  }

  getSourceFeeds() {
    return [
      { id: 'latest', name: 'Últimos' },
      { id: 'trending', name: 'Tendencias' },
      { id: 'rating', name: 'Mejor valorados' },
      { id: 'alphabet', name: 'A-Z' },
    ];
  }

  async getSearchTags() {
    if (this.tags) return this.tags;
    const $ = cheerio.load(await this.get(`${SITE}/manga/`));
    const tags = [];
    const seen = new Set();
    $('input[name="genre[]"], a[href*="/manga-genre/"]').each((i, el) => {
      const node = $(el);
      let id, label;
      if (node.is('input')) {
        id = (node.attr('value') || '').trim();
        label = node.closest('label').text().trim() || node.next('label').text().trim();
      } else {
        const m = /\/manga-genre\/([^/?#]+)/i.exec(node.attr('href') || '');
        id = m ? decodeURIComponent(m[1]) : '';
        label = node.text().replace(/\(\d+\)\s*$/, '').trim();
      }
      if (id && label && !seen.has(id)) {
        seen.add(id);
        tags.push({ id, label });
      }
    });
    this.tags = tags;
    return tags;
  }

  async getSearchResults(request, metadata) {
    const query = ((request && request.title) || '').trim();
    const tags = (request && request.includedTags) || [];
    const page = (metadata && metadata.page) || 1;
    let url;
    const order = ['latest', 'trending', 'rating', 'alphabet'].includes(request && request.feed) ? request.feed : 'latest';
    const base = page > 1 ? `${SITE}/page/${page}/` : `${SITE}/`;
    if (query) {
      url = `${base}?s=${encodeURIComponent(query)}&post_type=wp-manga`;
    } else if (tags.length) {
      const genre = encodeURIComponent(tags[0].id);
      url = `${base}?s=&post_type=wp-manga&genre[]=${genre}&m_orderby=${order}`;
    } else {
      url = `${base}?s=&post_type=wp-manga&m_orderby=${order}`;
    }
    const $ = cheerio.load(await this.get(url));
    const results = [];
    const seen = new Set();
    if ($('.sr-card').length) {
      $('.sr-card').each((i, el) => {
        const card = $(el);
        const link = card.find('.sr-card-title a, .sr-card-img a').first();
        const mangaId = slugOf(link.attr('href'));
        const title = card.find('.sr-card-title').first().text().trim() || link.attr('title') || '';
        const image = pickImg(card.find('img').first());
        if (mangaId && title && !seen.has(mangaId)) {
          seen.add(mangaId);
          results.push({ mangaId, title, image, medium: 'comics', referer: `${SITE}/` });
        }
      });
    } else {
      $('#loop-content a[href*="/manga/"], .mp-grid a[href*="/manga/"]').each((i, el) => {
        const a = $(el);
        const img = a.find('img').first();
        if (!img.length) return;
        const mangaId = slugOf(a.attr('href'));
        const infoBox = a.children('div').eq(1).clone();
        infoBox.find('.mp-metarow, time, svg').remove();
        const title = (infoBox.text() || a.attr('title') || img.attr('alt') || '').replace(/\s+/g, ' ').trim();
        const image = pickImg(img);
        if (mangaId && title && !seen.has(mangaId)) {
          seen.add(mangaId);
          results.push({ mangaId, title, image, medium: 'comics', referer: `${SITE}/` });
        }
      });
    }
    const hasNext = $(`a[href*="/page/${page + 1}/"]`).length > 0 || $('a.next.page-numbers, a.nextpostslink').length > 0;
    return { results, metadata: results.length && hasNext ? { page: page + 1 } : undefined };
  }

  async getMangaDetails(mangaId) {
    const url = `${SITE}/manga/${encodeURIComponent(mangaId)}/`;
    const $ = cheerio.load(await this.get(url));
    const title = $('h1').first().text().trim() || mangaId;
    const image = abs($('meta[property="og:image"]').attr('content')) || pickImg($('img.wp-post-image').first());
    const desc = $('.summary__content p, .description-summary p')
      .map((i, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter(Boolean)
      .join('\n\n');
    const tags = [];
    const seen = new Set();
    $('a[href*="/manga-genre/"]').each((i, el) => {
      const t = $(el).text().trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        tags.push(t);
      }
    });
    const statusText = $('.post-status .summary-content, .sr-badge span').first().text().trim() || $('.summary-heading:contains("Estado")').next('.summary-content').text().trim();
    const author = $('a[href*="/manga-author/"]').map((i, el) => $(el).text().trim()).get().filter(Boolean).join(', ') || undefined;
    const artist = $('a[href*="/manga-artist/"]').map((i, el) => $(el).text().trim()).get().filter(Boolean).join(', ') || undefined;
    return {
      mangaInfo: {
        title,
        image,
        desc,
        author,
        artist,
        status: parseStatus(statusText),
        tags,
        webURL: url,
        medium: 'comics',
        referer: `${SITE}/`,
      },
    };
  }

  async getChapters(mangaId) {
    const mangaUrl = `${SITE}/manga/${encodeURIComponent(mangaId)}/`;
    let html = await this.post(`${mangaUrl}ajax/chapters/`, '', { Referer: mangaUrl }).catch(() => '');
    if (!html || !/wp-manga-chapter/.test(html)) html = await this.get(mangaUrl);
    const $ = cheerio.load(html);
    const chapters = [];
    const seen = new Set();
    $('li.wp-manga-chapter a[href]').each((i, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      const m = /\/manga\/[^/]+\/([^?#]+?)\/?$/i.exec(href);
      const chapSlug = m ? decodeURIComponent(m[1]).replace(/^\/+|\/+$/g, '') : '';
      if (!chapSlug || seen.has(chapSlug)) return;
      seen.add(chapSlug);
      const name = a.text().replace(/\s+/g, ' ').trim() || chapSlug;
      chapters.push({
        id: chapSlug,
        chapterId: chapSlug,
        name,
        number: parseChapterNumber(name, chapSlug),
      });
    });
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const url = `${SITE}/manga/${encodeURIComponent(mangaId)}/${chapterId.split('/').map(encodeURIComponent).join('/')}/`;
    const $ = cheerio.load(await this.get(url));
    const pages = [];
    const seen = new Set();
    $('img.wp-manga-chapter-img, .reading-content img').each((i, el) => {
      const img = $(el);
      const u = abs(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src'));
      if (u && !seen.has(u)) {
        seen.add(u);
        pages.push(u);
      }
    });
    if (!pages.length) throw new Error('BarManga: chapter returned no pages');
    return { id: chapterId, mangaId, pages, referer: `${SITE}/` };
  }

  async get(url, headers = {}) {
    const res = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { 'User-Agent': UA, Referer: `${SITE}/`, ...headers } }));
    if (res.status < 200 || res.status >= 300) throw new Error(`BarManga: HTTP ${res.status} from ${url}`);
    return String(res.data);
  }

  async post(url, body, headers = {}) {
    const res = await this.requests.schedule(App.createRequest({ url, method: 'POST', body, headers: { 'User-Agent': UA, Referer: `${SITE}/`, 'X-Requested-With': 'XMLHttpRequest', ...headers } }));
    if (res.status < 200 || res.status >= 300) throw new Error(`BarManga: HTTP ${res.status} from ${url}`);
    return String(res.data);
  }
}

module.exports = { Source };

;(function () {
  var Source = module.exports && module.exports.Source;
  if (typeof Source !== 'function') return;

  var FLAGS = {"check":true,"explicit":false};
  var REFUSAL = 'This title is blocked by the content filter.';

  var ALWAYS = /lolicon|lolikon|rorikon|shotacon|shotakon|toddlercon|toddlerkon|jailbait|child porn|pornografia infantil|boku no pico|kodomo no jikan|ロリコン|ショタコン|лоликон|шотакон|сётакон|萝莉控|蘿莉控|正太控|롤리콘|쇼타콘|لوليكون|شوتاكون/;
  var SPLIT = /\b(?:loli|shota|toddler) con\b/;
  var CHARACTER = /\blolis?\b|\bshotas?\b|ロリ|ショタ|萝莉|蘿莉|正太|로리|쇼타|лоли|шота|لولي|شوتا/;
  var NAMED = /\b(?:lolis?|lolita|shotas?)\b/;
  var PUPIL = /school ?girls?\b|school ?boys?\b|elementary school|middle school|junior high|high ?school (?:girl|boy|student)|primary school|colegial[a-z]*|escuela (?:primaria|secundaria)|de primaria|estudiantes? de (?:secundaria|preparatoria)|\bni[ñn][ao]s?\b|\bni[ñn]it[ao]s?\b|shou?gakusei|chuu?gakusei|\bj[kcs]\b|女子[小中高]|[小中]学生|초등학생|중학생|여고생/;
  var SHOWS = /\bben ?10\b|loud house|casa ruidosa|casa loud|gravity falls|phineas (?:and|y) ferb|powerpuff|chicas superpoderosas|dexter'?s lab|laboratorio de dexter|odd ?parents|padrinos magicos|steven universe|adventure time|hora de aventuras?|teen titans|jovenes titanes|kim possible|danny phantom|jimmy neutron|american dragon|amazing world of gumball|mundo de gumball|\brugrats\b|dora the explorer|dora la exploradora|lilo (?:and|y|&) stitch|the incredibles|los increibles|turning red|total drama|isla del drama|owl house|\bamphibia\b|star vs\.? (?:the )?(?:forces|las fuerzas)|miraculous|my hero academia|boku no hero|\bnaruto\b|pokemon|\bdigimon\b|doraemon|crayon shin|yotsuba|made in abyss|spy ?x ?family|ro ?kyu ?bu/;
  var BARE = new Set(['loli', 'lolis', 'lolita', 'shota', 'shotas', 'ロリ', 'ショタ', '萝莉', '蘿莉', '正太', '로리', '쇼타', 'лоли', 'шота', 'لولي', 'شوتا', 'underage', 'preteen', 'pre teen', 'pedophilia', 'paedophilia', 'pedofilia', 'child abuse', 'cub']);
  var EXPLICIT = new Set(['adult', 'adults', 'adulto', 'adultos', 'adulte', 'adultes', 'hentai', 'smut', 'erotic', 'erotica', 'erotico', 'erotique', 'erotik', 'pornographic', 'pornografico', 'pornografia', 'porn', 'porno', 'nsfw', '18+', '+18', '19+', '+19', 'r18', 'r 18', 'explicit', 'explicit sex', 'sexual content', 'sexual violence', 'uncensored', 'sin censura', 'dewasa', 'yetiskin', 'ผู้ใหญ่', '成人', 'エロ', '色情', '성인', 'بالغين', 'للبالغين']);

  var refused = new Set();
  var cleared = new Set();
  var pending = new Map();

  function fold(value) {
    var text = String(value === undefined || value === null ? '' : value).toLowerCase();
    if (text.normalize) text = text.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
    return text.replace(/[_\-‐-―]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function words(value, out) {
    if (value === undefined || value === null) return out;
    if (Array.isArray(value)) {
      value.forEach(function (one) {
        words(one, out);
      });
    } else if (typeof value === 'object') {
      words(value.label || value.name || value.title || value.id, out);
      if (value.tags) words(value.tags, out);
    } else {
      out.push(fold(value));
    }
    return out;
  }

  function banned(word) {
    return ALWAYS.test(word) || SPLIT.test(word) || CHARACTER.test(word) || BARE.has(word) || (FLAGS.explicit && (SHOWS.test(word) || PUPIL.test(word)));
  }

  function blocks(item) {
    if (!item || typeof item !== 'object') return false;
    var names = words([item.title, item.titles, item.altTitles], []);
    var tags = words([item.tags, item.genres], []);
    var explicit = FLAGS.explicit || Number(item.ageRating) >= 18 || tags.some(function (tag) {
      return EXPLICIT.has(tag);
    });
    if (names.some(function (name) { return ALWAYS.test(name) || (explicit && NAMED.test(name)); })) return true;
    if (FLAGS.explicit && names.concat(tags).some(function (word) { return SHOWS.test(word) || PUPIL.test(word); })) return true;
    return tags.some(function (tag) {
      if (ALWAYS.test(tag) || SPLIT.test(tag)) return true;
      if (BARE.has(tag)) return explicit;
      return CHARACTER.test(tag);
    });
  }

  function keep(list) {
    return list.filter(function (item) {
      if (!item) return true;
      var id = String(item.mangaId);
      if (refused.has(id)) return false;
      if (!blocks(item)) return true;
      refused.add(id);
      return false;
    });
  }

  function refusedQuery(request) {
    if (!request) return false;
    var query = fold(request.title);
    if (ALWAYS.test(query) || (FLAGS.explicit && (NAMED.test(query) || SHOWS.test(query) || PUPIL.test(query)))) return true;
    return words(request.includedTags, []).some(banned);
  }

  function prune(list) {
    if (!Array.isArray(list)) return list;
    var out = [];
    list.forEach(function (entry) {
      if (entry && Array.isArray(entry.tags)) {
        out.push(Object.assign({}, entry, { tags: prune(entry.tags) }));
        return;
      }
      var said = words(entry, []);
      if (entry && typeof entry === 'object') said.push(fold(entry.id));
      if (!said.some(banned)) out.push(entry);
    });
    return out;
  }

  var proto = Source.prototype;
  function wrap(name, make) {
    var inner = proto[name];
    if (typeof inner === 'function') proto[name] = make(inner);
  }

  wrap('getSearchResults', function (inner) {
    return async function (request) {
      if (refusedQuery(request)) return { results: [] };
      var out = await inner.apply(this, arguments);
      var list = Array.isArray(out) ? out : out && out.results;
      if (!Array.isArray(list)) return out;
      var kept = keep(list);
      if (kept.length === list.length) return out;
      return Array.isArray(out) ? kept : Object.assign({}, out, { results: kept });
    };
  });

  wrap('getMangaDetails', function (inner) {
    return function (mangaId) {
      var self = this;
      var args = arguments;
      var id = String(mangaId);
      var work = (async function () {
        if (refused.has(id)) throw new Error(REFUSAL);
        var out = await inner.apply(self, args);
        var info = out && (out.mangaInfo || out);
        if (blocks(info)) {
          refused.add(id);
          throw new Error(REFUSAL);
        }
        cleared.add(id);
        if (info && Array.isArray(info.related)) info.related = keep(info.related);
        return out;
      })();
      pending.set(id, work);
      var done = function () {
        if (pending.get(id) === work) pending.delete(id);
      };
      work.then(done, done);
      return work;
    };
  });

  async function allow(self, id) {
    if (refused.has(id)) throw new Error(REFUSAL);
    if (!FLAGS.check || cleared.has(id) || typeof self.getMangaDetails !== 'function') return;
    try {
      await (pending.get(id) || self.getMangaDetails(id));
    } catch (error) {
      if (refused.has(id) || FLAGS.explicit) throw error;
    }
  }

  ['getChapters', 'getChapterDetails', 'getVideos', 'getChapterDates', 'getPageData'].forEach(function (name) {
    wrap(name, function (inner) {
      return async function (mangaId) {
        await allow(this, String(mangaId));
        return inner.apply(this, arguments);
      };
    });
  });

  wrap('getSearchTags', function (inner) {
    return async function () {
      return prune(await inner.apply(this, arguments));
    };
  });

  wrap('getSourceFeeds', function (inner) {
    return function () {
      var feeds = inner.apply(this, arguments);
      if (!Array.isArray(feeds)) return feeds;
      return feeds.filter(function (feed) {
        return !feed || !(banned(fold(feed.name)) || banned(fold(feed.id)));
      });
    };
  });
})();
