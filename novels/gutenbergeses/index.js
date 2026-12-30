const SITE = 'https://www.gutenberg.org';

function qs(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

function clean(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.books = new Map();
  }

  getSourceFeeds() {
    return [
      { id: 'downloads', name: 'Popular' },
      { id: 'release_date', name: 'Newest' },
      { id: 'title', name: 'A-Z' },
    ];
  }

  async getSearchResults(request, metadata) {
    if (request && request.medium && request.medium !== 'novel') return { results: [] };
    const start = (metadata && metadata.start) || 1;
    const words = ((request && request.title) || '').trim();
    const sort = (request && request.feed && request.feed !== 'recent' ? request.feed : 'downloads');
    const url = `${SITE}/ebooks/search/?${qs({ query: `${words} l.es`.trim(), sort_order: sort, start_index: start > 1 ? start : '' })}`;
    const $ = cheerio.load(await this.get(url));
    const results = $('li.booklink a.link')
      .map((i, el) => {
        const id = (/\/ebooks\/(\d+)/.exec($(el).attr('href') || '') || [])[1];
        if (!id) return null;
        return {
          mangaId: id,
          title: clean($(el).find('.title').text()).replace(/\s*\(Spanish\)$/, ''),
          author: clean($(el).find('.subtitle').text()) || undefined,
          image: `${SITE}/cache/epub/${id}/pg${id}.cover.medium.jpg`,
          webURL: `${SITE}/ebooks/${id}`,
          medium: 'novel',
        };
      })
      .get()
      .filter(Boolean);
    const more = $(`a[href*="start_index=${start + results.length}"]`).length > 0;
    return { results, metadata: more && results.length ? { start: start + results.length } : undefined };
  }

  async getMangaDetails(mangaId) {
    const $ = cheerio.load(await this.get(`${SITE}/ebooks/${encodeURIComponent(mangaId)}`));
    const rows = (label) =>
      $('table.bibrec tr, table tr')
        .filter((i, el) => clean($(el).find('th').first().text()) === label)
        .map((i, el) => clean($(el).find('td').first().text()))
        .get()
        .filter(Boolean);
    const people = rows('Author').map((a) => {
      const name = a.replace(/,\s*-?\d{3,4}\??-?\d{0,4}\??\s*$/, '');
      const parts = name.split(', ');
      return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name;
    });
    const subjects = rows('Subject');
    const summary = rows('Summary')[0];
    return {
      mangaInfo: {
        title: rows('Title')[0] || clean($('h1').first().text()) || mangaId,
        image: `${SITE}/cache/epub/${mangaId}/pg${mangaId}.cover.medium.jpg`,
        author: people.join(', ') || undefined,
        desc: summary || subjects.join(' · ') || rows('Title')[0] || mangaId,
        tags: subjects.slice(0, 12),
        status: 'COMPLETED',
        completed: true,
        webURL: `${SITE}/ebooks/${mangaId}`,
        medium: 'novel',
      },
    };
  }

  async parsed(mangaId) {
    const cached = this.books.get(mangaId);
    if (cached && Date.now() - cached.at < 600000) return cached.chapters;
    const $ = cheerio.load(await this.get(`${SITE}/cache/epub/${encodeURIComponent(mangaId)}/pg${encodeURIComponent(mangaId)}-images.html`));
    $('#pg-header, #pg-footer, section.pg-boilerplate, script, style').remove();
    const chapters = [];
    let part = '';
    let current = { title: 'Inicio', text: [] };
    $('body')
      .find('h1, h2, h3, p')
      .each((i, el) => {
        const tag = el.tagName || el.name;
        const text = clean($(el).text());
        if (!text) return;
        if (tag === 'p') {
          current.text.push(text);
          return;
        }
        if (current.text.length) chapters.push(current);
        if (tag === 'h2' || tag === 'h1') part = text;
        current = { title: tag === 'h3' && part ? `${part} - ${text}` : text, text: [] };
      });
    if (current.text.length) chapters.push(current);
    if (!chapters.length) throw new Error('Project Gutenberg: this book has no readable text in HTML');
    this.books.set(mangaId, { at: Date.now(), chapters });
    return chapters;
  }

  async getChapters(mangaId) {
    const chapters = await this.parsed(mangaId);
    return chapters.map((c, i) => ({ id: String(i), name: c.title.slice(0, 120), number: i + 1 })).reverse();
  }

  async getChapterDetails(mangaId, chapterId) {
    const chapter = (await this.parsed(mangaId))[Number(chapterId)];
    if (!chapter) throw new Error('Project Gutenberg: this chapter is no longer in the book');
    return { id: chapterId, mangaId, pages: [], text: chapter.text.join('\n\n') };
  }

  async get(url) {
    const response = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { Accept: 'text/html' } }));
    if (response.status < 200 || response.status >= 300) throw new Error(`Project Gutenberg: HTTP ${response.status}`);
    return String(response.data);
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
