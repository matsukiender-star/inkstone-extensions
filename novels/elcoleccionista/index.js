const API = 'https://public-api.wordpress.com/rest/v1.1/sites/elcoleccionistadenovelas.wordpress.com';

const PAGE_SIZE = 20;
const POST_CACHE_MS = 5 * 60 * 1000;
const POST_FIELDS = 'ID,title,URL,content,featured_image,categories';

function plain(html) {
  return cheerio.load(`<div>${html || ''}</div>`)('div').first().text().trim();
}

function driveIdOf(href) {
  const match = /drive\.google\.com\/(?:open\?id=|file\/d\/|uc\?(?:export=download&(?:amp;)?)?id=)([\w-]{20,})/.exec(href || '');
  return match ? match[1] : null;
}

function isAdult(post) {
  return Object.keys(post.categories || {}).some((name) => /\+18|er[oó]tic/i.test(name));
}

function coverOf(post) {
  if (post.featured_image) return post.featured_image;
  const $ = cheerio.load(post.content || '');
  return $('img[src]').first().attr('src') || undefined;
}

function partialOf(post) {
  const title = { mangaId: String(post.ID), title: plain(post.title), image: coverOf(post), webURL: post.URL, medium: 'novel' };
  if (isAdult(post)) title.ageRating = 18;
  return title;
}

const FIELDS = [
  ['author', /^(autor|autor\(a\)|escritor)$/i],
  ['genres', /^g[eé]neros?$/i],
  ['status', /^estado$/i],
  ['synopsis', /^(sinopsis|sipnosis|sin[oó]psis|resumen)$/i],
];

// The post lists its fields as "Label: value", and older posts put the colon or the value on the next line. Any other label ends the field before it. A post without a synopsis label gets its longest paragraph.
function fieldsOf(content) {
  const $ = cheerio.load(content || '');
  $('a[href*="drive.google.com"]').remove();
  $('br').replaceWith('\n');
  $('p, div, h1, h2, h3, h4, li, strong, b').append('\n');
  const lines = [];
  for (const raw of $.root().text().split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (line.startsWith(':') && lines.length) lines[lines.length - 1] += line;
    else lines.push(line);
  }
  const fields = { author: [], genres: [], status: [], synopsis: [], other: [] };
  let current = 'other';
  for (const line of lines) {
    const match = /^([^:]{2,40}?)\s*:\s*(.*)$/.exec(line);
    if (match) {
      const found = FIELDS.find(([, pattern]) => pattern.test(match[1].trim()));
      current = found ? found[0] : 'other';
      if (match[2]) fields[current].push(match[2]);
    } else {
      fields[current].push(line);
    }
  }
  if (!fields.synopsis.length) {
    const longest = fields.other.reduce((best, line) => (line.length > best.length ? line : best), '');
    if (longest.length >= 120) fields.synopsis.push(longest);
  }
  return fields;
}

function statusOf(text) {
  if (/activ|en curso|al d[ií]a|progreso|emisi[oó]n|public[aá]ndose/i.test(text)) return 'ONGOING';
  if (/complet|finaliz|terminad/i.test(text)) return 'COMPLETED';
  if (/pausa|abandon|cancel|hiatus/i.test(text)) return 'HIATUS';
  return 'UNKNOWN';
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.posts = new Map();
    this.categories = null;
  }

  getSourceFeeds() {
    return [{ id: 'latest', name: 'Latest' }];
  }

  async getSearchTags() {
    if (!this.categories) {
      this.categories = this.json(`${API}/categories?number=100&fields=slug,name,post_count`).then((reply) =>
        (reply.categories || [])
          .filter((category) => category.post_count >= 3)
          .map((category) => ({ id: category.slug, label: plain(category.name) })),
      );
      this.categories.catch(() => {
        this.categories = null;
      });
    }
    return this.categories;
  }

  async getSearchResults(request, metadata) {
    if (request && request.medium && request.medium !== 'novel') return { results: [] };
    const query = ((request && request.title) || '').trim();
    const tag = ((request && request.includedTags) || [])[0];
    const page = (metadata && metadata.page) || 1;
    let url = `${API}/posts/?number=${PAGE_SIZE}&page=${page}&order_by=date&fields=${POST_FIELDS}`;
    if (query) url += `&search=${encodeURIComponent(query)}`;
    if (tag) url += `&category=${encodeURIComponent(tag.id)}`;
    const reply = await this.json(url);
    const posts = reply.posts || [];
    for (const post of posts) this.posts.set(String(post.ID), { at: Date.now(), promise: Promise.resolve(post) });
    return {
      results: posts.map(partialOf),
      metadata: page * PAGE_SIZE < (reply.found || 0) ? { page: page + 1 } : undefined,
    };
  }

  post(mangaId) {
    const cached = this.posts.get(mangaId);
    if (cached && Date.now() - cached.at < POST_CACHE_MS) return cached.promise;
    const promise = this.json(`${API}/posts/${encodeURIComponent(mangaId)}?fields=${POST_FIELDS}`);
    this.posts.set(mangaId, { at: Date.now(), promise });
    promise.catch(() => this.posts.delete(mangaId));
    return promise;
  }

  async getMangaDetails(mangaId) {
    const post = await this.post(mangaId);
    const fields = fieldsOf(post.content);
    const genres = fields.genres
      .join(',')
      .split(/,|\s-\s/)
      .map((genre) => genre.replace(/\.$/, '').trim())
      .filter((genre) => genre && genre.length < 30);
    const mangaInfo = {
      ...partialOf(post),
      author: fields.author.join(' ').replace(/\.$/, '').trim() || undefined,
      desc: fields.synopsis.join('\n\n') || plain(post.title),
      status: statusOf(fields.status.join(' ')),
      tags: genres,
    };
    return { mangaInfo };
  }

  async getChapters(mangaId) {
    const post = await this.post(mangaId);
    const $ = cheerio.load(post.content || '');
    const chapters = [];
    const seen = new Set();
    $('a[href]').each((i, el) => {
      const file = driveIdOf($(el).attr('href'));
      const name = $(el).text().replace(/\s+/g, ' ').trim();
      if (!file || seen.has(file)) return;
      seen.add(file);
      chapters.push({ id: file, chapterId: file, name: name || `Archivo ${chapters.length + 1}` });
    });
    if (!chapters.length) throw new Error('El Coleccionista: the novel has no files');
    return chapters.map((chapter, i) => ({ ...chapter, number: i + 1 })).reverse();
  }

  async getChapterDetails(mangaId, chapterId) {
    return {
      id: chapterId,
      mangaId,
      pages: [],
      book: { url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(chapterId)}&export=download&confirm=t` },
    };
  }

  async json(url) {
    const response = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { Accept: 'application/json' } }));
    if (response.status < 200 || response.status >= 300) throw new Error(`El Coleccionista: HTTP ${response.status} from ${url}`);
    return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  }
}

module.exports = { Source };

;(function () {
  var Source = module.exports && module.exports.Source;
  if (typeof Source !== 'function') return;

  var FLAGS = {"check":true,"explicit":true};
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
