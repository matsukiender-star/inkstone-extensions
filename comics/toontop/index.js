const SITE = 'https://toontop.io';
const API = 'https://api.toontop.io';
const IMAGE_REFERER = 'https://toontop.io/';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', sort: 'latest' },
  { id: 'views', name: 'Most Viewed', sort: 'views' },
  { id: 'top', name: 'Top Rated', sort: 'rating' },
  { id: 'bookmarks', name: 'Most Bookmarked', sort: 'bookmarks' },
  { id: 'newest', name: 'Newest Titles', sort: 'newest' },
];

const EXPLICIT_GENRES = ['adult', 'smut', 'uncensored', 'rape'];
const MATURE_GENRES = ['mature', 'ecchi', 'incest', 'milf', 'fetish', 'bdsm', 'ntr', 'doujinshi'];
const EXPLICIT_WORDS = /\bsex|\bnud(?:e|ity)\b|\bnaked\b|\blewd\b|\berotic|\bonahole|\bfuck|\bcreampie|\bcum\b|\bpussy\b|\bcock\b|\bdick\b|\bhorny\b|\bslut|\bporn|\bmilf\b|\bhentai\b|\bsmut\b|\bsperm\b|\bdildo|\bbanging\b|\bmolest|\bsextoy|\bintercourse\b|\bbreeding\b|\bhardcore\b/i;

const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', 'on hold': 'HIATUS', 'on hiatus': 'HIATUS', hiatus: 'HIATUS', canceled: 'CANCELLED', cancelled: 'CANCELLED' };

function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function qs(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

function genreNames(t) {
  return (Array.isArray(t && t.genres) ? t.genres : []).map((g) => oneLine(g && typeof g === 'object' ? g.name : g)).filter(Boolean);
}

function ageOf(t) {
  if (!t) return 0;
  const genres = genreNames(t).map((g) => g.toLowerCase());
  const words = [t.name].concat(Array.isArray(t.alt_names) ? t.alt_names.map((a) => (a && a.name) || '') : [], [t.alt_name || '']);
  const rating = String(t.content_rating || '').toLowerCase();
  if (t.is_adult === true || rating === 'erotica' || rating === 'pornographic') return 18;
  if (genres.some((g) => EXPLICIT_GENRES.indexOf(g) >= 0 || g.indexOf('hentai') >= 0)) return 18;
  if (words.some((w) => EXPLICIT_WORDS.test(oneLine(w)))) return 18;
  if (rating === 'suggestive' || genres.some((g) => MATURE_GENRES.indexOf(g) >= 0)) return 16;
  return 0;
}

function coverOf(url) {
  const u = oneLine(url);
  return /^https?:\/\//i.test(u) ? u : '';
}

function pageUrl(u) {
  const s = oneLine(u);
  return /^https?:\/\//i.test(s) ? s : '';
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.genres = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async api(path) {
    let last = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await this.requests.schedule(
        App.createRequest({ url: `${API}${path}`, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } }),
      );
      if (response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504) {
        last = response.status;
        await pause(700);
        continue;
      }
      if (response.status === 404) throw new Error('Toontop: not found (HTTP 404)');
      if (response.status < 200 || response.status >= 300) throw new Error(`Toontop: HTTP ${response.status}`);
      let body = null;
      try {
        body = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
      } catch (e) {
        throw new Error('Toontop answered something that is not JSON');
      }
      if (!body || body.success === false) throw new Error('Toontop: ' + ((body && body.message) || 'request refused'));
      return body.data;
    }
    throw new Error(`Toontop: HTTP ${last}`);
  }

  async getSearchTags() {
    if (!this.genres) {
      let list = [];
      try {
        const data = await this.api('/genres');
        list = Array.isArray(data && data.items) ? data.items : [];
      } catch (e) {
        console.error('Toontop genre list failed: ' + (e && e.message));
      }
      this.genres = list
        .map((g) => ({ id: oneLine(g && g.slug).toLowerCase(), label: oneLine(g && g.name) }))
        .filter((g) => /^[a-z0-9-]+$/.test(g.id) && g.label);
    }
    return this.genres.map((g) => ({ id: g.id, label: g.label }));
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const feed = FEEDS.find((f) => f.id === (request && request.feed)) || FEEDS[0];
    const genres = (Array.isArray(request && request.includedTags) ? request.includedTags : [])
      .map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t).toLowerCase())
      .filter((g) => /^[a-z0-9-]+$/.test(g));
    const page = (metadata && Number(metadata.page)) || 1;
    const data = await this.api(
      '/titles/search?' + qs({ page, limit: 20, sort: feed.sort, q: query, genres: genres.join(',') }),
    );
    const items = Array.isArray(data && data.items) ? data.items : [];
    const results = [];
    for (const it of items) {
      if (!it || !it.id || !oneLine(it.name) || it.is_raw === true) continue;
      const card = {
        mangaId: String(it.id),
        title: oneLine(it.name),
        image: coverOf(it.cover),
        referer: IMAGE_REFERER,
        medium: 'comics',
        ageRating: ageOf(it),
        tags: genreNames(it),
        summary: oneLine(it.summary),
        webURL: it.url ? SITE + it.url : undefined,
      };
      results.push(card);
    }
    const more = !!(data && data.pagination && data.pagination.has_next);
    return { results, metadata: more ? { page: page + 1 } : undefined };
  }

  async getMangaDetails(mangaId) {
    const d = await this.api(`/titles/${encodeURIComponent(mangaId)}`);
    const t = d && d.title;
    if (!t || !oneLine(t.name)) throw new Error('Toontop: title not found');
    if (t.is_raw === true) throw new Error('Toontop: this title is a raw scan, not an English translation');
    const info = {
      title: oneLine(t.name),
      image: coverOf(t.cover),
      referer: IMAGE_REFERER,
      desc: oneLine(t.summary) ? String(t.summary).replace(/\r/g, '').trim() : undefined,
      status: STATUS[oneLine(t.status).toLowerCase()] || 'UNKNOWN',
      tags: genreNames(t),
      webURL: t.url ? SITE + t.url : undefined,
      medium: 'comics',
      ageRating: ageOf(t),
    };
    const authors = (Array.isArray(t.authors) ? t.authors : []).map((a) => oneLine(a && a.name)).filter(Boolean);
    if (authors.length) info.author = authors.join(', ');
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const data = await this.api(`/titles/${encodeURIComponent(mangaId)}/chapters`);
    const rows = Array.isArray(data && data.chapters) ? data.chapters : [];
    const chapters = [];
    for (const ch of rows) {
      if (!ch || !ch.id) continue;
      const number = Number(ch.number);
      const row = {
        id: String(ch.id),
        chapterId: String(ch.id),
        name: oneLine(ch.name) || (Number.isFinite(number) ? `Chapter ${number}` : 'Chapter'),
        number: Number.isFinite(number) ? number : 0,
      };
      const time = Date.parse(ch.updated_at || '');
      if (Number.isFinite(time)) row.time = time;
      chapters.push(row);
    }
    if (!chapters.length) throw new Error('Toontop has no chapters for this title yet');
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const d = await this.api(`/titles/${encodeURIComponent(mangaId)}/chapters/${encodeURIComponent(chapterId)}/images`);
    const pages = (Array.isArray(d && d.images) ? d.images : []).map(pageUrl).filter(Boolean);
    if (!pages.length) throw new Error('Toontop has no pages for this chapter yet');
    return { id: String(chapterId), mangaId, pages, referer: IMAGE_REFERER };
  }
}

module.exports = { Source };
