function repairText(text) {
  const value = String(text === undefined || text === null ? '' : text);
  if (!/[\u00c2-\u00f4][\u0080-\u00bf]/.test(value)) return value;
  try {
    return decodeURIComponent(escape(value));
  } catch (e) {
    return value;
  }
}

const SITE = 'https://kuramanga.com';
const PAGE_ROWS = 21;
const JSON_ROWS = 18;

const FEEDS = [
  { id: 'latest', name: 'Latest Updates' },
  { id: 'popular', name: 'Popular Today' },
  { id: 'new', name: 'New Releases' },
  { id: 'az', name: 'A to Z' },
];

const GENRES_18 = ['adult', 'smut', 'hentai', 'erotica', 'explicit sex', 'hardcore', 'borderline h', 'uncensored', 'bdsm', 'threesome', 'incest'];
const GENRES_16 = ['mature', 'ecchi'];
const INDEX_18 = ['Smut', 'Explicit Sex', 'Borderline H', 'Uncensored', 'Hentai', 'Erotica', 'Hardcore'];
const INDEX_16 = ['Mature', 'Ecchi'];

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text)
    .replace(/\s+/g, ' ')
    .trim();
}

function ageOfGenres(genres) {
  const names = (genres || []).map((g) => oneLine(g).toLowerCase());
  if (names.some((g) => GENRES_18.indexOf(g) >= 0)) return 18;
  if (names.some((g) => GENRES_16.indexOf(g) >= 0)) return 16;
  return 0;
}

function slugOf(href) {
  const m = String(href || '').match(/^(?:https?:\/\/[^/]+)?\/([^/?#]+)\/?(?:[?#].*)?$/);
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]);
  } catch (e) {
    return m[1];
  }
}

function coverOf(src) {
  const url = String(src || '').trim();
  if (!/^https:\/\//.test(url)) return '';
  return url.replace(/class=thumbq75/, 'class=cardq75');
}

function parseDate(text) {
  const m = String(text || '').match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/);
  if (!m) return undefined;
  const month = MONTHS[m[1].toLowerCase()];
  if (month === undefined) return undefined;
  return Date.UTC(Number(m[3]), month, Number(m[2]));
}

function statusOf(text) {
  const key = oneLine(text).toLowerCase().replace(/[\s-]+/g, '_');
  if (key === 'ongoing') return 'ONGOING';
  if (key === 'completed') return 'COMPLETED';
  if (key === 'hiatus' || key === 'on_hold') return 'HIATUS';
  if (key === 'canceled' || key === 'cancelled') return 'CANCELLED';
  return 'UNKNOWN';
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.pages = new Map();
    this.home = null;
    this.tags = null;
    this.hard = null;
    this.hardAt = 0;
    this.hardLoading = null;
    this.soft = null;
    this.softAt = 0;
    this.softLoading = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async get(url, headers) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const target = attempt === 0 ? url : url + (url.indexOf('?') >= 0 ? '&' : '?') + 'r=1';
      try {
        const response = await this.requests.schedule(App.createRequest({ url: target, method: 'GET', headers: headers || {} }));
        if (response.status >= 502 && response.status <= 504 && attempt === 0) {
          last = new Error(`KuraManga: HTTP ${response.status}`);
          continue;
        }
        return response;
      } catch (e) {
        if (e && (e.kind === 'challenge' || e.kind === 'blocked')) throw e;
        last = e;
      }
    }
    throw last || new Error('KuraManga: request failed');
  }

  async html(path) {
    const response = await this.get(`${SITE}${path}`);
    if (response.status === 404) {
      const error = new Error('KuraManga: not found (HTTP 404)');
      error.notFound = true;
      throw error;
    }
    if (response.status < 200 || response.status >= 300) throw new Error(`KuraManga: HTTP ${response.status}`);
    return repairText(response.data);
  }

  async list(query) {
    const response = await this.get(`${SITE}/search?ajax=1&${query}`, { 'X-Requested-With': 'XMLHttpRequest' });
    if (response.status < 200 || response.status >= 300) throw new Error(`KuraManga: HTTP ${response.status}`);
    let body;
    try {
      body = JSON.parse(repairText(response.data));
    } catch (e) {
      throw new Error('KuraManga answered something that is not JSON');
    }
    if (!body || body.error || !Array.isArray(body.data)) throw new Error('KuraManga search failed');
    return { rows: body.data, total: Number(body.total) || 0 };
  }

  async genreSet(name) {
    const set = new Set();
    const first = await this.list(`adult=0&genre=${encodeURIComponent(name)}&page=1`);
    for (const row of first.rows) if (row && row.normalized_title) set.add(String(row.normalized_title));
    const pages = Math.min(6, Math.ceil(first.total / JSON_ROWS));
    const rest = [];
    for (let page = 2; page <= pages; page++) rest.push(this.list(`adult=0&genre=${encodeURIComponent(name)}&page=${page}`));
    for (const more of await Promise.all(rest)) for (const row of more.rows) if (row && row.normalized_title) set.add(String(row.normalized_title));
    return set;
  }

  async unionOf(names) {
    try {
      const sets = await Promise.all(names.map((n) => this.genreSet(n)));
      const all = new Set();
      sets.forEach((set) => set.forEach((slug) => all.add(slug)));
      return all;
    } catch (e) {
      console.error('KuraManga rating index failed: ' + (e && e.message));
      return null;
    }
  }

  async ratingIndex() {
    const fresh = (at) => at && Date.now() - at < 1800000;
    if (!fresh(this.hardAt)) {
      if (!this.hardLoading) {
        this.hardLoading = this.unionOf(INDEX_18).then((set) => {
          this.hardLoading = null;
          if (set) {
            this.hard = set;
            this.hardAt = Date.now();
          }
        });
      }
      await this.hardLoading;
    }
    if (!fresh(this.softAt) && !this.softLoading) {
      this.softLoading = this.unionOf(INDEX_16).then((set) => {
        this.softLoading = null;
        if (set) {
          this.soft = set;
          this.softAt = Date.now();
        }
      });
    }
    if (this.softLoading) await Promise.race([this.softLoading, new Promise((resolve) => setTimeout(resolve, 2500))]);
    return { hard: this.hard || new Set(), hardOk: fresh(this.hardAt), soft: this.soft || new Set() };
  }

  rateCard(slug, flagged, genres, index) {
    if (flagged) return 18;
    const fromGenres = ageOfGenres(genres);
    if (fromGenres > 0) return fromGenres;
    if (index.hard.has(slug)) return 18;
    if (index.soft.has(slug)) return 16;
    return index.hardOk ? 0 : undefined;
  }

  async getSearchTags() {
    if (!this.tags) {
      const $ = cheerio.load(await this.html('/search'));
      const names = [];
      $('#genresDropdown a').each((i, a) => {
        const name = oneLine($(a).text());
        if (name && names.indexOf(name) < 0) names.push(name);
      });
      if (!names.length) throw new Error('KuraManga: the genre list was not found on the search page');
      this.tags = names.map((n) => ({ id: n, label: n }));
    }
    return this.tags;
  }

  jsonCard(row) {
    const slug = oneLine(row && row.normalized_title);
    const title = oneLine(row && row.title);
    if (!slug || !title) return null;
    const genres = Array.isArray(row.genres) ? row.genres.map((g) => oneLine(g)).filter(Boolean) : [];
    const card = { mangaId: slug, title, image: coverOf(row.thumb), referer: SITE + '/', tags: genres, medium: 'comics' };
    const summary = oneLine(row.summary);
    if (summary) card.summary = summary;
    card.ageRating = row.is_adult ? 18 : ageOfGenres(genres);
    return card;
  }

  async homeHtml() {
    if (this.home && Date.now() - this.home.at < 60000) return this.home.promise;
    const promise = this.html('/');
    this.home = { at: Date.now(), promise };
    promise.catch(() => {
      if (this.home && this.home.promise === promise) this.home = null;
    });
    return promise;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const genres = included.map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t)).filter(Boolean);
    const page = Math.max(1, Number(metadata && metadata.page) || 1);
    const feed = String((request && request.feed) || FEEDS[0].id);

    if (query || genres.length || feed === 'az') {
      let q = `page=${page}`;
      if (query) q += `&name=${encodeURIComponent(query)}`;
      if (genres.length) q += `&genre=${encodeURIComponent(genres.join(','))}`;
      const { rows, total } = await this.list(q);
      const results = [];
      const seen = new Set();
      for (const row of rows) {
        const card = this.jsonCard(row);
        if (card && !seen.has(card.mangaId)) {
          seen.add(card.mangaId);
          results.push(card);
        }
      }
      return { results, metadata: results.length && page * JSON_ROWS < total ? { page: page + 1 } : undefined };
    }

    if (feed === 'popular' || feed === 'new') {
      if (page > 1) return { results: [], metadata: undefined };
      const [html, index] = await Promise.all([this.homeHtml(), this.ratingIndex().catch(() => ({ hard: new Set(), hardOk: false, soft: new Set() }))]);
      const $ = cheerio.load(html);
      const wanted = feed === 'popular' ? 'popular today' : 'new releases';
      const results = [];
      const seen = new Set();
      $('section').each((i, section) => {
        if (oneLine($(section).find('h2.section-title').first().text()).toLowerCase() !== wanted) return;
        $(section)
          .find('.glide__slide a.sp-card')
          .each((j, a) => {
            const card = $(a);
            const slug = slugOf(card.attr('href'));
            const title = oneLine(card.find('.sp-cap h3').first().text());
            if (!slug || !title || seen.has(slug)) return;
            seen.add(slug);
            const tags = card
              .find('.sp-ov-tags span')
              .map((k, s) => oneLine($(s).text()))
              .get()
              .filter(Boolean);
            const flagged = card.hasClass('is-adult') || card.find('.sp-b-adult').length > 0;
            const item = { mangaId: slug, title, image: coverOf(card.find('img').first().attr('src')), referer: SITE + '/', tags, medium: 'comics' };
            const summary = oneLine(card.find('.sp-ov-sum').first().text());
            if (summary && !/^No summary available/i.test(summary)) item.summary = summary;
            const age = this.rateCard(slug, flagged, tags, index);
            if (age !== undefined) item.ageRating = age;
            results.push(item);
          });
      });
      if (!results.length) throw new Error('KuraManga: the home page sliders were not found');
      return { results, metadata: undefined };
    }

    let html;
    try {
      html = await this.html(page > 1 ? `/?page=${page}` : '/');
    } catch (e) {
      if (e && e.notFound && page > 1) return { results: [], metadata: undefined };
      throw e;
    }
    const index = await this.ratingIndex().catch(() => ({ hard: new Set(), hardOk: false, soft: new Set() }));
    const $ = cheerio.load(html);
    const results = [];
    const seen = new Set();
    $('.update-list .update-row')
      .not('.lu-reserve')
      .each((i, row) => {
        const r = $(row);
        const link = r.find('a.update-series-link').first();
        const slug = slugOf(link.attr('href'));
        const title = oneLine(link.text());
        if (!slug || !title || seen.has(slug)) return;
        seen.add(slug);
        const item = { mangaId: slug, title, image: coverOf(r.find('.update-thumb img').first().attr('src')), referer: SITE + '/', medium: 'comics' };
        const age = this.rateCard(slug, r.hasClass('is-adult'), [], index);
        if (age !== undefined) item.ageRating = age;
        results.push(item);
      });
    if (!results.length && page === 1) throw new Error('KuraManga: the Latest Updates list was not found on the home page');
    return { results, metadata: results.length >= PAGE_ROWS ? { page: page + 1 } : undefined };
  }

  titlePage(slug) {
    const key = String(slug);
    const kept = this.pages.get(key);
    if (kept && Date.now() - kept.at < 180000) return kept.promise;
    const promise = this.html(`/${encodeURIComponent(key)}`);
    this.pages.set(key, { at: Date.now(), promise });
    promise.catch(() => {
      const now = this.pages.get(key);
      if (now && now.promise === promise) this.pages.delete(key);
    });
    return promise;
  }

  async getMangaDetails(mangaId) {
    const $ = cheerio.load(await this.titlePage(mangaId));
    const title = oneLine($('h1.manga-title').first().text());
    if (!title) throw new Error('KuraManga: title not found');
    const genres = $('.genre-list a')
      .map((i, a) => oneLine($(a).text()))
      .get()
      .filter(Boolean);
    const info = {
      title,
      image: coverOf($('.cover-image').first().attr('src')),
      referer: SITE + '/',
      status: statusOf($('.mp-status').first().text()),
      tags: genres,
      webURL: `${SITE}/${encodeURIComponent(mangaId)}`,
      medium: 'comics',
    };
    const desc = oneLine($('.summary-inner').first().text());
    if (desc) info.desc = desc;
    info.ageRating = $('.adult-badge').length > 0 ? 18 : ageOfGenres(genres);
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const $ = cheerio.load(await this.titlePage(mangaId));
    const rows = [];
    const seen = new Set();
    $('#chapterList .chapter-item').each((i, el) => {
      const link = $(el).find('a').first();
      const id = String(link.attr('href') || '').split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
      if (!/^chapter-/.test(id) || seen.has(id)) return;
      seen.add(id);
      const name = oneLine(link.text()) || id.replace(/^chapter-/, 'Chapter ').replace('-', '.');
      const n = name.match(/(\d+(?:\.\d+)?)/);
      const fromId = id.match(/^chapter-(\d+)(?:-(\d+))?$/);
      const row = { id, chapterId: id, name };
      if (n) row.number = parseFloat(n[1]);
      else if (fromId) row.number = parseFloat(fromId[1] + (fromId[2] ? '.' + fromId[2] : ''));
      const time = parseDate($(el).find('time').first().text());
      if (time !== undefined) row.time = time;
      rows.push(row);
    });
    const declared = oneLine($('.mp-panel-sub').first().text()).match(/(\d+)\s+chapters?/i);
    if (declared && rows.length < Number(declared[1])) throw new Error(`KuraManga: read ${rows.length} of ${declared[1]} chapters`);
    return rows;
  }

  async getChapterDetails(mangaId, chapterId) {
    const $ = cheerio.load(await this.html(`/${encodeURIComponent(mangaId)}/${encodeURIComponent(chapterId)}`));
    const pages = [];
    $('.chapter-images img').each((i, img) => {
      const url = oneLine($(img).attr('src') || $(img).attr('data-src'));
      if (/^https?:\/\//.test(url) && pages.indexOf(url) < 0) pages.push(url);
    });
    if (!pages.length) throw new Error('KuraManga has no pages for this chapter');
    return { id: chapterId, mangaId, pages, referer: SITE + '/' };
  }
}

module.exports = { Source };
