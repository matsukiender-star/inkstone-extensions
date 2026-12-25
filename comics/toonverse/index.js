const SITE = 'https://toonverse.net';
const API = 'https://api.toonverse.net/api';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const PAGE = 48;

const FEEDS = [
  { id: 'popular', name: 'Most Viewed', sortBy: 'popular' },
  { id: 'updated', name: 'Recently Updated', sortBy: 'updated' },
  { id: 'rating', name: 'Top Rated', sortBy: 'rating' },
];

const GENRES_FALLBACK = [
  'Action', 'Adventure', 'Comedy', 'Drama', 'Dungeons', 'Ecchi', 'Fantasy', 'Horror', 'Mecha', 'Music', 'Mystery', 'Necromancer', 'Police',
  'Psychological', 'Romance', 'Sci-Fi', 'Sexually Explicit', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller', 'Violence',
];

const SIXTEEN_TAGS = ['Psychosexual', 'Non consenual', 'Gore', 'Light spice'];

const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS', cancelled: 'CANCELLED', dropped: 'CANCELLED' };

function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function absolute(u) {
  const s = oneLine(u);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' ? SITE + s : '';
}

function ageOf(x) {
  const genres = (Array.isArray(x && x.genres) ? x.genres : []).map((g) => oneLine(g && g.name));
  const tags = (Array.isArray(x && x.tags) ? x.tags : []).map((t) => oneLine(t && t.name));
  if ((x && x.isAdult === true) || genres.indexOf('Sexually Explicit') >= 0) return 18;
  if (genres.indexOf('Ecchi') >= 0 || tags.some((t) => SIXTEEN_TAGS.indexOf(t) >= 0)) return 16;
  return 0;
}

function authorOf(raw) {
  const s = oneLine(raw);
  return s && s.toLowerCase() !== 'unknown' ? s : '';
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.pending = new Map();
    this.genres = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async api(path) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      let response;
      try {
        response = await this.requests.schedule(App.createRequest({ url: `${API}${path}`, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } }));
      } catch (e) {
        if (attempt === 1) throw e;
        await pause(700);
        continue;
      }
      last = response;
      if (response.status === 200) {
        let body;
        try {
          body = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
        } catch (e) {
          throw new Error('ToonVerse answered something that is not JSON');
        }
        if (!body || body.success !== true) {
          const message = oneLine(body && body.error && body.error.message);
          throw new Error(message ? `ToonVerse: ${message}` : 'ToonVerse answered without success');
        }
        return body.data;
      }
      if (response.status === 404) throw new Error('ToonVerse: not found (HTTP 404)');
      if (response.status !== 429 && (response.status < 502 || response.status > 504)) break;
      await pause(700);
    }
    throw new Error(`ToonVerse: HTTP ${last ? last.status : 0}`);
  }

  async getSearchTags() {
    if (!this.genres) {
      let list = null;
      try {
        const data = await this.api('/series/genres');
        if (Array.isArray(data) && data.length) {
          list = data.map((g) => ({ id: oneLine(g && g.slug), label: oneLine(g && g.name) })).filter((g) => g.id && g.label);
        }
      } catch (e) {
        console.error('ToonVerse genre list failed: ' + (e && e.message));
      }
      this.genres = list && list.length ? list : GENRES_FALLBACK.map((name) => ({ id: name.toLowerCase().replace(/\s+/g, '-'), label: name }));
    }
    return this.genres;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const wanted = FEEDS.find((f) => f.id === (request && request.feed));
    const feed = wanted || FEEDS.find((f) => f.id === 'updated');
    const names = (Array.isArray(request && request.includedTags) ? request.includedTags : [])
      .map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t))
      .filter(Boolean);
    const offset = metadata && Number(metadata.offset) > 0 ? Math.floor(Number(metadata.offset)) : 0;
    let path = `/series?limit=${PAGE}&offset=${offset}`;
    if (query) path += `&search=${encodeURIComponent(query)}&sortBy=relevance&sortOrder=desc`;
    else path += `&sortBy=${feed.sortBy}&sortOrder=desc`;
    if (names.length) path += `&genres=${encodeURIComponent(names.join(','))}&genreMode=and`;
    const data = await this.api(path);
    const list = Array.isArray(data && data.items) ? data.items : [];
    const results = [];
    for (const it of list) {
      const title = oneLine(it && it.title);
      const slug = oneLine(it && it.slug);
      if (!it || !slug || !title) continue;
      const card = { mangaId: slug, title, image: absolute(it.coverUrl), medium: 'comics', ageRating: ageOf(it) };
      const author = authorOf(it.author);
      if (author) card.author = author;
      results.push(card);
    }
    const more = !!(data && data.hasMore === true) && list.length > 0;
    return { results, metadata: more ? { offset: offset + list.length } : undefined };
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

  detail(slug) {
    return this.once(`d:${slug}`, () => this.api(`/series/slug/${encodeURIComponent(slug)}`));
  }

  async getMangaDetails(mangaId) {
    const m = await this.detail(mangaId);
    const title = oneLine(m && m.title);
    if (!title) throw new Error('ToonVerse: title not found');
    const genres = (Array.isArray(m.genres) ? m.genres : []).map((g) => oneLine(g && g.name)).filter(Boolean);
    const tags = (Array.isArray(m.tags) ? m.tags : []).map((t) => oneLine(t && t.name)).filter(Boolean);
    const info = {
      title,
      image: absolute(m.coverUrl),
      status: STATUS[oneLine(m.status).toLowerCase()] || 'UNKNOWN',
      tags: genres.concat(tags.filter((t) => genres.indexOf(t) < 0)),
      webURL: `${SITE}/series/${oneLine(m.slug) || mangaId}`,
      medium: 'comics',
      ageRating: ageOf(m),
    };
    const desc = String(m.description === undefined || m.description === null ? '' : m.description).trim();
    if (desc) info.desc = desc;
    const author = authorOf(m.author);
    const artist = authorOf(m.artist);
    const names = [author, artist].filter((n, i, all) => n && all.indexOf(n) === i);
    if (names.length) info.author = names.join(', ');
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const m = await this.detail(mangaId);
    const id = oneLine(m && m.id);
    if (!id) throw new Error('ToonVerse: title not found');
    const rows = [];
    let offset = 0;
    let total = 0;
    do {
      const data = await this.api(`/series/${encodeURIComponent(id)}/chapters?limit=500&offset=${offset}`);
      const list = Array.isArray(data && data.chapters) ? data.chapters : [];
      total = Number(data && data.total) || 0;
      if (!list.length) break;
      rows.push(...list);
      offset += list.length;
    } while (offset < total);
    const seen = new Set();
    const chapters = [];
    for (const r of rows) {
      const number = Number(r && r.number);
      if (!Number.isFinite(number)) continue;
      const key = String(number);
      if (seen.has(key)) continue;
      seen.add(key);
      const chapter = { id: key, name: oneLine(r.title) || `Chapter ${key}`, number };
      const time = Date.parse(String(r.publishedAt || ''));
      if (Number.isFinite(time)) chapter.time = time;
      chapters.push(chapter);
    }
    if (!chapters.length) throw new Error('ToonVerse has no chapters for this title yet');
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const number = oneLine(chapterId);
    if (!/^\d+(\.\d+)?$/.test(number)) throw new Error('ToonVerse: unknown chapter ' + number);
    const data = await this.api(`/reading/chapter/${encodeURIComponent(mangaId)}/${encodeURIComponent(number)}`);
    const raw = data && data.chapter && Array.isArray(data.chapter.pages) ? data.chapter.pages : [];
    const pages = raw.map((p) => absolute(p && p.imageUrl)).filter(Boolean);
    if (!pages.length) throw new Error('ToonVerse has no pages for this chapter yet');
    return { id: number, mangaId, pages };
  }
}

module.exports = { Source };
