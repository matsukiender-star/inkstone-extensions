const SITE = 'https://mangaberri.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', sort: '' },
  { id: 'popular', name: 'Most Read', sort: 'popular' },
  { id: 'title', name: 'Title A-Z', sort: 'title' },
];

const GENRES = [
  'Action', 'Adventure', 'Animals', 'Comedy', 'Cooking', 'Crime', 'Demons', 'Drama', 'Ecchi', 'Fantasy', 'Girls Love', 'Gore', 'Gourmet', 'Gyaru', 'Harem', 'Horror',
  'Isekai', 'Iyashikei', 'Josei', 'Kids', 'Magic', 'Manhua', 'Manhwa', 'Manhwa/Manhua', 'Martial Arts', 'Mecha', 'Military', 'Music', 'Mystery', 'Ninja', 'Office',
  'Oneshot', 'Parody', 'Psychological', 'Romance', 'School', 'School Life', 'Sci-Fi', 'Seinen', 'Shoujo', 'Shounen', 'Slice of Life', 'Space', 'Sports', 'Super Power',
  'Supernatural', 'Survival', 'Suspense', 'Thriller', 'Vampire',
];

const MATURE_GENRES = ['Ecchi', 'Gore'];

const STATUS = { ongoing: 'ONGOING', finished: 'COMPLETED', discontinued: 'CANCELLED' };

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function absolute(url) {
  const s = oneLine(url);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' ? SITE + s : `${SITE}/${s}`;
}

function slugOf(href) {
  const m = /\/(?:title|read)\/([^/?#]+)/.exec(String(href || ''));
  return m ? m[1] : '';
}

function ageOf(genres) {
  return genres.some((g) => MATURE_GENRES.indexOf(g) >= 0) ? 16 : 0;
}

function timeOf(text) {
  const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(String(text || ''));
  if (!m || MONTHS[m[1]] === undefined) return undefined;
  return Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2]));
}

function pagerOf(html) {
  const m = /Page\s+(\d+)\s+of\s+(\d+)/.exec(String(html || ''));
  return m ? { page: Number(m[1]), total: Number(m[2]) } : null;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.pending = new Map();
    this.matureIndex = null;
    this.matureBuild = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map((name) => ({ id: name, label: name }));
  }

  async html(path) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.requests.schedule(App.createRequest({ url: SITE + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html' } }));
        if (response.status !== 429 && (response.status < 502 || response.status > 504)) {
          if (response.status < 200 || response.status >= 300) throw new Error(`MangaBerri: HTTP ${response.status} for ${path}`);
          return String(response.data || '');
        }
        last = response;
      } catch (e) {
        if (attempt === 1 || /MangaBerri/.test(String(e.message))) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    throw new Error(`MangaBerri: HTTP ${last ? last.status : 0} for ${path}`);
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

  async matureSlugs() {
    if (this.matureIndex && Date.now() - this.matureIndex.at < 1800000) return this.matureIndex.slugs;
    if (!this.matureBuild) {
      this.matureBuild = (async () => {
        const slugs = new Set();
        for (const genre of MATURE_GENRES) {
          for (let page = 1; page <= 50; page++) {
            const h = await this.html(`/browse?genre=${encodeURIComponent(genre)}${page > 1 ? `&page=${page}` : ''}`);
            const cards = this.cards(h);
            cards.forEach((c) => slugs.add(c.mangaId));
            const pager = pagerOf(h);
            if (!cards.length || !pager || page >= pager.total) break;
          }
        }
        this.matureIndex = { at: Date.now(), slugs };
        return slugs;
      })().finally(() => {
        this.matureBuild = null;
      });
    }
    return this.matureBuild;
  }

  cards(html) {
    const $ = cheerio.load(String(html || ''));
    const out = [];
    $('article.manga-card').each((_, el) => {
      const mangaId = slugOf($(el).find('a[href*="/title/"]').first().attr('href'));
      const title = oneLine($(el).find('h3').first().text());
      if (!mangaId || !title) return;
      out.push({ mangaId, title, image: absolute($(el).find('img').first().attr('src')), medium: 'comics', ageRating: 0 });
    });
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const first = included[0];
    const genre = oneLine(first && typeof first === 'object' ? first.id || first.label : first);
    const page = (metadata && Number(metadata.page)) || 1;
    if (query && query.length < 3) return { results: [], metadata: undefined };
    const params = [];
    if (query) params.push(`q=${encodeURIComponent(query)}`);
    if (genre) params.push(`genre=${encodeURIComponent(genre)}`);
    if (feed.sort) params.push(`sort=${feed.sort}`);
    if (page > 1) params.push(`page=${page}`);
    const h = await this.html('/browse' + (params.length ? `?${params.join('&')}` : ''));
    const results = this.cards(h);
    if (!results.length) return { results: [], metadata: undefined };
    const mature = await this.matureSlugs();
    for (const r of results) r.ageRating = mature.has(r.mangaId) ? 16 : 0;
    const pager = pagerOf(h);
    const next = pager && page < pager.total ? { page: page + 1 } : undefined;
    return { results, metadata: next };
  }

  async getMangaDetails(mangaId) {
    const slug = slugOf(`/title/${mangaId}`);
    if (!slug) throw new Error('MangaBerri: unknown title id');
    const h = await this.once(`t:${slug}`, () => this.html(`/title/${encodeURIComponent(slug)}`));
    const $ = cheerio.load(h);
    const title = oneLine($('section.detail h1').first().text());
    if (!title) throw new Error('MangaBerri: title not found');
    const genres = $('section.detail .tags a').map((_, a) => oneLine($(a).text())).get().filter(Boolean);
    const eyebrow = oneLine($('section.detail .eyebrow').first().text()).toLowerCase();
    const statusWord = (/^(ongoing|finished|discontinued)\b/.exec(eyebrow) || [])[1];
    const author = oneLine($('section.detail h1').first().next('p.muted').text());
    const desc = $('section.detail .synopsis').first().text().replace(/\r/g, '').trim();
    const info = {
      title,
      image: absolute($('section.detail img.detail-cover').attr('src')),
      desc: desc || undefined,
      status: STATUS[statusWord] || 'UNKNOWN',
      tags: genres,
      webURL: `${SITE}/title/${slug}`,
      medium: 'comics',
      ageRating: ageOf(genres),
    };
    if (author) info.author = author;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const slug = slugOf(`/title/${mangaId}`);
    if (!slug) throw new Error('MangaBerri: unknown title id');
    const h = await this.once(`t:${slug}`, () => this.html(`/title/${encodeURIComponent(slug)}`));
    const $ = cheerio.load(h);
    let links = $('a[data-chapter-group="chapters"]').get();
    if (!links.length) links = $('a[data-chapter-group="volumes"]').get();
    const rows = [];
    links.forEach((el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      const m = /\/read\/([^/?#]+)\/(\d+)/.exec(href);
      if (!m || m[1] !== slug) return;
      const name = oneLine(a.find('strong').first().text());
      if (!name) return;
      rows.push({ id: m[2], name, time: timeOf(a.find('span').first().text()) });
    });
    const total = rows.length;
    const seen = new Set();
    const chapters = [];
    rows.forEach((row, index) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      const num = /^Chapter\s+(\d+(?:\.\d+)?)/i.exec(row.name);
      const number = num ? Number(num[1]) : total - index;
      const chapter = { id: row.id, name: row.name, number };
      if (row.time !== undefined) chapter.time = row.time;
      chapters.push(chapter);
    });
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = slugOf(`/title/${mangaId}`);
    const id = String(chapterId || '').replace(/\D/g, '');
    if (!slug || !id) throw new Error('MangaBerri: unknown chapter');
    const h = await this.html(`/read/${encodeURIComponent(slug)}/${id}`);
    const $ = cheerio.load(h);
    const pages = $('img[data-page-image]').map((_, el) => absolute($(el).attr('src'))).get().filter(Boolean);
    if (!pages.length) throw new Error('MangaBerri has no pages for this chapter');
    return { id: String(chapterId), mangaId: slug, pages };
  }
}

module.exports = { Source };
