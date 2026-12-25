const SITE = 'https://mangadass.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', path: 'manga', order: 'latest' },
  { id: 'trending', name: 'Trending', path: 'manga', order: 'trending' },
  { id: 'rating', name: 'Top Rated', path: 'manga', order: 'rating' },
  { id: 'alphabet', name: 'A to Z', path: 'manga', order: 'alphabet' },
  { id: 'completed', name: 'Completed', path: 'completed', order: '' },
];

const GENRES = [
  ['action', 'Action'], ['adventure', 'Adventure'], ['cooking', 'Cooking'], ['comedy', 'Comedy'], ['doujinshi', 'Doujinshi'], ['drama', 'Drama'], ['ecchi', 'Ecchi'], ['fantasy', 'Fantasy'],
  ['gender-bender', 'Gender Bender'], ['harem', 'Harem'], ['horror', 'Horror'], ['historical', 'Historical'], ['isekai', 'Isekai'], ['josei', 'Josei'], ['mecha', 'Mecha'], ['mature', 'Mature'],
  ['mystery', 'Mystery'], ['medical', 'Medical'], ['martial-arts', 'Martial Arts'], ['psychological', 'Psychological'], ['shounen', 'Shounen'], ['sports', 'Sports'], ['shounen-ai', 'Shounen Ai'],
  ['shoujo-ai', 'Shoujo Ai'], ['sci-fi', 'Sci-Fi'], ['shoujo', 'Shoujo'], ['seinen', 'Seinen'], ['school-life', 'School Life'], ['slice-of-life', 'Slice of Life'], ['supernatural', 'Supernatural'],
  ['smut', 'Smut'], ['tragedy', 'Tragedy'], ['romance', 'Romance'], ['reincarnation', 'Reincarnation'], ['webtoon', 'Webtoon'], ['yaoi', 'Yaoi'], ['yuri', 'Yuri'], ['manhwa', 'Manhwa'], ['manhua', 'Manhua'],
];

const GENRES_18 = ['adult', 'smut', 'uncensored', 'erotica', 'hentai', 'pornographic', 'sexual-violence', 'explicit'];
const GENRES_16 = ['mature', 'ecchi', 'suggestive'];
const WORDS_18 = /\b(?:sex(?!y)\w*|erotic\w*|ero|orgasm\w*|onahole|porn\w*|slut\w*|fuck\w*|bang(?:s|ed|ing)?|milf\w*|nude|naked|cum|horny|erogenous|lewd|hentai|nympho\w*|uncensored|creampie|blowjob|handjob|gangbang|threesome|masturbat\w*|nipples?|penis|vagina|pussy)\b/i;
const WORDS_16 = /\bsexy\b/i;

const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS', cancelled: 'CANCELLED', canceled: 'CANCELLED', dropped: 'CANCELLED' };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const READ_AT_ONCE = 8;

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function absolute(url) {
  const s = oneLine(url);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return `https:${s}`;
  return s.charAt(0) === '/' ? SITE + s : `${SITE}/${s}`;
}

function piece(value) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s) || s.indexOf('..') >= 0) throw new Error(`MangaDass: unknown address piece ${s}`);
  return s;
}

function slugOf(href) {
  const m = /\/manga\/([^/?#]+)/.exec(String(href || ''));
  return m ? m[1] : '';
}

function ageOf(genreSlugs, title) {
  const slugs = genreSlugs.map((g) => oneLine(g).toLowerCase());
  if (slugs.some((g) => GENRES_18.indexOf(g) >= 0) || WORDS_18.test(String(title || ''))) return 18;
  if (slugs.some((g) => GENRES_16.indexOf(g) >= 0) || WORDS_16.test(String(title || ''))) return 16;
  return 0;
}

function timeOf(text) {
  const m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(String(text || ''));
  if (!m || MONTHS[m[2].toLowerCase()] === undefined) return undefined;
  return Date.UTC(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
}

function pagerOf($) {
  const active = Number(oneLine($('ul.pagination li.active a').first().text()));
  const next = $('ul.pagination li.next').length > 0 && !$('ul.pagination li.next').hasClass('disabled');
  return { active: active || 0, next };
}

function parseTitle($, slug) {
  const rows = {};
  $('.post-content_item').each((_, el) => {
    const key = oneLine($(el).find('.summary-heading').text()).replace(/:$/, '').toLowerCase();
    if (key && rows[key] === undefined) rows[key] = $(el);
  });
  const text = (key) => (rows[key] ? oneLine(rows[key].find('.summary-content').text()) : '');
  const genreLinks = rows['genre(s)'] ? rows['genre(s)'].find('.genres-content a').get() : [];
  const genreSlugs = genreLinks.map((a) => oneLine(($(a).attr('href') || '').replace(/^.*\/manga-genre\//, '')));
  const genres = genreLinks.map((a) => oneLine($(a).text()));
  const title = oneLine($('.post-title h1').first().text());
  const people = (key) =>
    rows[key]
      ? rows[key]
          .find('a')
          .map((_, a) => oneLine($(a).text()))
          .get()
          .filter(Boolean)
      : [];
  const alt = text('alternative')
    .split(/\s+\/\s+/)
    .map(oneLine)
    .filter((s) => s && s !== title);
  const paragraphs = $('.ss-manga p')
    .map((_, p) => $(p).text().replace(/\r/g, '').trim())
    .get()
    .filter(Boolean);
  const summary = paragraphs.length ? paragraphs.join('\n\n') : $('.ss-manga').text().replace(/\r/g, '').trim();
  return {
    slug,
    title,
    image: absolute($('.summary_image img').first().attr('data-src') || $('.summary_image img').first().attr('src')),
    alt,
    authors: people('author(s)').filter((n) => !/^updating$/i.test(n)),
    genres,
    genreSlugs,
    status: STATUS[text('status').toLowerCase()] || 'UNKNOWN',
    type: text('type'),
    summary,
  };
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.pending = new Map();
    this.facts = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map(([id, label]) => ({ id, label }));
  }

  async html(path) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.requests.schedule(App.createRequest({ url: SITE + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } }));
        if (response.status !== 429 && (response.status < 502 || response.status > 504)) {
          if (response.status === 404) throw new Error('MangaDass: not found (HTTP 404)');
          if (response.status < 200 || response.status >= 300) throw new Error(`MangaDass: HTTP ${response.status} for ${path}`);
          return String(response.data || '');
        }
        last = response;
      } catch (e) {
        if (attempt === 1 || /MangaDass/.test(String(e.message))) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    throw new Error(`MangaDass: HTTP ${last ? last.status : 0} for ${path}`);
  }

  once(key, make) {
    const hit = this.pending.get(key);
    if (hit && Date.now() - hit.at < 120000) return hit.promise;
    const promise = make();
    this.pending.set(key, { at: Date.now(), promise });
    promise.catch(() => {
      if (this.pending.get(key) && this.pending.get(key).promise === promise) this.pending.delete(key);
    });
    return promise;
  }

  titleHtml(slug) {
    return this.once(`t:${slug}`, () => this.html(`/manga/${slug}`));
  }

  cards(html) {
    const $ = cheerio.load(String(html || ''));
    const out = [];
    $('div.page-item-detail').each((_, el) => {
      const a = $(el).find('.item-title a').first();
      const slug = slugOf(a.attr('href'));
      const title = oneLine(a.text() || a.attr('title'));
      if (!slug || !title || /^\d+$/.test(slug) || /\sRaw$/i.test(title)) return;
      const img = $(el).find('img').first();
      out.push({ slug, title, image: absolute(img.attr('data-src') || img.attr('src')) });
    });
    return { cards: out, pager: pagerOf($) };
  }

  async factsOf(slug) {
    const known = this.facts.get(slug);
    if (known) return known;
    try {
      const $ = cheerio.load(await this.html(`/manga/${slug}`));
      const t = parseTitle($, slug);
      if (!t.title) return null;
      const facts = { genreSlugs: t.genreSlugs, age: ageOf(t.genreSlugs, t.title) };
      this.facts.set(slug, facts);
      return facts;
    } catch (e) {
      return null;
    }
  }

  async rateAll(cards) {
    const facts = new Array(cards.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < cards.length) {
        const i = next++;
        facts[i] = await this.factsOf(cards[i].slug);
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, cards.length) }, worker));
    return cards.map((c, i) => ({ card: c, facts: facts[i] }));
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const chosen = included
      .map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t).toLowerCase())
      .filter((g) => GENRES.some((x) => x[0] === g));
    const first = (metadata && Number(metadata.page)) || 1;
    for (let page = first; page < first + 5; page++) {
      let path;
      if (query) path = `/search?q=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ''}`;
      else if (chosen.length) path = `/manga-genre/${piece(chosen[0])}/${page}`;
      else if (feed.path === 'completed') path = `/completed/${page}`;
      else path = `/manga/${page}?orderby=${feed.order}`;
      const { cards, pager } = this.cards(await this.html(path));
      if (page > 1 && pager.active !== page) return { results: [], metadata: undefined };
      const rated = await this.rateAll(cards);
      const wanted = query && chosen.length ? chosen : query ? [] : chosen.slice(1);
      const results = [];
      for (const { card, facts } of rated) {
        if (wanted.length && (!facts || !wanted.every((g) => facts.genreSlugs.indexOf(g) >= 0))) continue;
        results.push({ mangaId: card.slug, title: card.title, image: card.image, medium: 'comics', ageRating: facts ? facts.age : 18 });
      }
      if (results.length || !pager.next) return { results, metadata: pager.next ? { page: page + 1 } : undefined };
    }
    return { results: [], metadata: undefined };
  }

  async getMangaDetails(mangaId) {
    const slug = piece(mangaId);
    const $ = cheerio.load(await this.titleHtml(slug));
    const t = parseTitle($, slug);
    if (!t.title) throw new Error('MangaDass: title not found');
    const info = {
      title: t.title,
      image: t.image,
      status: t.status,
      tags: t.genres,
      webURL: `${SITE}/manga/${slug}`,
      medium: 'comics',
      ageRating: ageOf(t.genreSlugs, t.title),
    };
    if (t.summary) info.desc = t.summary;
    if (t.authors.length) info.author = t.authors.join(', ');
    if (t.alt.length) info.altTitles = t.alt;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const slug = piece(mangaId);
    const $ = cheerio.load(await this.titleHtml(slug));
    const rows = [];
    $('li.a-h').each((_, li) => {
      const a = $(li).find('a.chapter-name').first();
      const m = /^\/manga\/([^/?#]+)\/([^/?#]+)$/.exec(String(a.attr('href') || ''));
      const name = oneLine(a.text());
      if (!m || m[1] !== slug || !name) return;
      rows.push({ id: m[2], name, time: timeOf($(li).find('.chapter-time').text()) });
    });
    const total = rows.length;
    const seen = new Set();
    const chapters = [];
    rows.forEach((row, index) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      const named = /(\d+(?:\.\d+)?)/.exec(row.name);
      const slugged = /^chapter-(\d+)(?:-(\d+))?/.exec(row.id);
      const number = named ? Number(named[1]) : slugged ? Number(slugged[2] ? `${slugged[1]}.${slugged[2]}` : slugged[1]) : total - index;
      const chapter = { id: row.id, name: row.name, number };
      if (row.time !== undefined) chapter.time = row.time;
      chapters.push(chapter);
    });
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = piece(mangaId);
    const id = piece(chapterId);
    const $ = cheerio.load(await this.html(`/manga/${slug}/${id}`));
    const pages = [];
    $('img').each((_, el) => {
      if (!/^p\d+$/.test(String($(el).attr('class') || '').trim())) return;
      const url = absolute($(el).attr('data-src') || $(el).attr('src'));
      if (url) pages.push(url);
    });
    if (!pages.length) throw new Error('MangaDass has no pages for this chapter');
    return { id: String(chapterId), mangaId: slug, pages };
  }
}

module.exports = { Source };
