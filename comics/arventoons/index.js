const SITE = 'https://arventoons.com';
const API = 'https://api.arventoons.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'updated', name: 'Latest Updates' },
  { id: 'new', name: 'Newest Added' },
  { id: 'trending', name: 'Trending' },
  { id: 'most-read', name: 'Most Read' },
];

const GENRES = [
  ['action', 'Action'], ['adventure', 'Adventure'], ['comedy', 'Comedy'], ['drama', 'Drama'], ['fantasy', 'Fantasy'], ['romance', 'Romance'], ['horror', 'Horror'], ['mystery', 'Mystery'],
  ['slice-of-life', 'Slice of Life'], ['sports', 'Sports'], ['supernatural', 'Supernatural'], ['martial-arts', 'Martial Arts'], ['isekai', 'Isekai'], ['school', 'School'],
  ['system', 'System'], ['revenge', 'Revenge'], ['historical', 'Historical'],
];

const ADULT_LABELS = ['adult', 'smut', 'hentai', 'erotica', 'erotic', 'nsfw', 'porn', 'pornographic', 'lewd', 'uncensored', 'bdsm', 'incest', 'explicit', 'sexual content', 'sexual violence'];
const MATURE_LABELS = ['mature', 'ecchi', 'gore', 'suggestive', 'sexual themes'];
const EXPLICIT_TITLE = /\b(hentai|porn|porno|erotic|erotica|nsfw|xxx|smut|lewd|uncensored)\b|18\+|\br-?18\b/i;

const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS' };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/[​-‏﻿]/g, '').replace(/\s+/g, ' ').trim();
}

function lower(text) {
  return oneLine(text).toLowerCase();
}

function pictureUrl(path, width) {
  const s = oneLine(path);
  if (!s) return '';
  const full = /^https?:\/\//i.test(s) ? s : API + (s.charAt(0) === '/' ? s : `/${s}`);
  return width && /\/uploads\/covers\//.test(full) ? `${full}?w=${width}` : full;
}

function timeOf(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(String(text || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) : undefined;
}

function genreNames(item) {
  return (Array.isArray(item && item.genres) ? item.genres : []).map((g) => oneLine(g && (g.name_en || g.slug))).filter(Boolean);
}

function tagNames(item) {
  return (Array.isArray(item && item.tags) ? item.tags : []).map(oneLine).filter(Boolean);
}

function ageOf(item, genres) {
  const names = tagNames(item).concat(genres);
  if (!names.length) return 18;
  const folded = names.map(lower);
  const words = [item && item.title].concat(Array.isArray(item && item.alt_titles) ? item.alt_titles : []);
  if (folded.some((n) => ADULT_LABELS.indexOf(n) >= 0) || words.some((w) => EXPLICIT_TITLE.test(oneLine(w)))) return 18;
  if (folded.some((n) => MATURE_LABELS.indexOf(n) >= 0)) return 16;
  return 0;
}

function numberText(n) {
  return String(Number(n));
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.members = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    try {
      const body = await this.json('/genres');
      const live = (Array.isArray(body && body.data) ? body.data : []).filter((g) => g && g.slug && Number(g.work_count) > 0).map((g) => ({ id: String(g.slug), label: oneLine(g.name_en || g.slug) }));
      if (live.length) return live;
    } catch (e) {
    }
    return GENRES.map(([id, label]) => ({ id, label }));
  }

  async json(path) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.requests.schedule(App.createRequest({ url: API + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } }));
        if (response.status !== 429 && (response.status < 502 || response.status > 504)) {
          if (response.status === 404) throw new Error('Arven Toons: not found (HTTP 404)');
          if (response.status === 401 || response.status === 403) throw new Error(`Arven Toons: this needs a sign in or coins (HTTP ${response.status})`);
          if (response.status < 200 || response.status >= 300) throw new Error(`Arven Toons: HTTP ${response.status} for ${path}`);
          try {
            return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
          } catch (e) {
            throw new Error('Arven Toons answered something that is not JSON');
          }
        }
        last = response;
      } catch (e) {
        if (attempt === 1 || /Arven Toons/.test(String(e.message))) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    throw new Error(`Arven Toons: HTTP ${last ? last.status : 0} for ${path}`);
  }

  async genreMembers(slug) {
    const hit = this.members.get(slug);
    if (hit && Date.now() - hit.at < 1800000) return hit.ids;
    const ids = new Set();
    for (let page = 1; page <= 20; page++) {
      const body = await this.json(`/genres/${encodeURIComponent(slug)}/works?page=${page}&limit=100`);
      (Array.isArray(body && body.data) ? body.data : []).forEach((w) => w && w.id && ids.add(String(w.id)));
      const meta = (body && body.meta) || {};
      if (page >= Number(meta.total_pages || 1)) break;
    }
    this.members.set(slug, { at: Date.now(), ids });
    return ids;
  }

  card(item) {
    const id = oneLine(item && item.id);
    const title = oneLine(item && item.title);
    if (!id || !title) return null;
    if (!item.latest_chapter) return null;
    const out = { mangaId: id, title, image: pictureUrl(item.cover_url, 320), medium: 'comics', ageRating: ageOf(item, genreNames(item)) };
    if (oneLine(item.slug)) out.webURL = `${SITE}/series/${oneLine(item.slug)}`;
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title).slice(0, 100);
    const feedId = (request && request.feed) || FEEDS[0].id;
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const genres = included.map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t)).filter(Boolean);
    const page = (metadata && Number(metadata.page)) || 1;
    let body;
    let filters = genres;
    if (query) {
      body = await this.json(`/works?page=${page}&limit=24&sort=updated&search=${encodeURIComponent(query)}`);
    } else if (genres.length) {
      body = await this.json(`/genres/${encodeURIComponent(genres[0])}/works?page=${page}&limit=24`);
      filters = genres.slice(1);
    } else if (feedId === 'trending' || feedId === 'most-read') {
      if (page > 1) return { results: [], metadata: undefined };
      body = await this.json(`/works/${feedId}?limit=20`);
      const ranked = (Array.isArray(body && body.data) ? body.data : []).map((w) => this.card(w)).filter(Boolean);
      return { results: ranked, metadata: undefined };
    } else {
      body = await this.json(`/works?page=${page}&limit=24${feedId === 'updated' ? '&sort=updated' : ''}`);
    }
    let results = (Array.isArray(body && body.data) ? body.data : []).map((w) => this.card(w)).filter(Boolean);
    for (const slug of filters) {
      const ids = await this.genreMembers(slug);
      results = results.filter((r) => ids.has(r.mangaId));
    }
    const meta = (body && body.meta) || {};
    const next = Number(meta.current_page || page) < Number(meta.total_pages || 1) ? { page: page + 1 } : undefined;
    return { results, metadata: next };
  }

  async getMangaDetails(mangaId) {
    const id = oneLine(mangaId);
    if (!id) throw new Error('Arven Toons: unknown title id');
    const [work, genreBody] = await Promise.all([
      this.json(`/works/${encodeURIComponent(id)}`),
      this.json(`/works/${encodeURIComponent(id)}/genres`).catch(() => null),
    ]);
    const title = oneLine(work && work.title);
    if (!title) throw new Error('Arven Toons: title not found');
    const genres = (Array.isArray(genreBody && genreBody.data) ? genreBody.data : []).map((g) => oneLine(g && (g.name_en || g.slug))).filter(Boolean);
    const tags = [];
    tagNames(work).concat(genres).forEach((t) => {
      if (!tags.some((x) => lower(x) === lower(t))) tags.push(t);
    });
    const paragraphs = String((work && work.description) || '').replace(/\r/g, '').split(/\n\s*\n/);
    if (paragraphs.length > 1 && /^\s*You are reading\b/.test(paragraphs[0]) && /bookmark/i.test(paragraphs[0])) paragraphs.shift();
    const desc = paragraphs.join('\n\n').trim();
    const info = {
      title,
      image: pictureUrl(work.cover_url, 480),
      desc: desc || undefined,
      status: STATUS[lower(work.status)] || 'UNKNOWN',
      tags,
      medium: 'comics',
      ageRating: ageOf(work, genres),
    };
    if (oneLine(work.slug)) info.webURL = `${SITE}/series/${oneLine(work.slug)}`;
    const author = oneLine(work.author);
    if (author) info.author = author;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const id = oneLine(mangaId);
    if (!id) throw new Error('Arven Toons: unknown title id');
    const path = (page) => `/works/${encodeURIComponent(id)}/chapters?page=${page}&limit=100`;
    const first = await this.json(path(1));
    const rows = Array.isArray(first && first.data) ? first.data.slice() : [];
    const pages = Number(first && first.meta && first.meta.total_pages) || 1;
    for (let start = 2; start <= pages; start += 4) {
      const batch = [];
      for (let p = start; p < start + 4 && p <= pages; p++) batch.push(this.json(path(p)));
      const bodies = await Promise.all(batch);
      bodies.forEach((b) => (Array.isArray(b && b.data) ? b.data : []).forEach((c) => rows.push(c)));
    }
    const seen = new Set();
    const chapters = [];
    rows.forEach((c) => {
      const cid = oneLine(c && c.id);
      const number = Number(c && c.chapter_number);
      if (!cid || !Number.isFinite(number) || seen.has(cid)) return;
      seen.add(cid);
      const label = oneLine(c.title);
      const name = label && !/\bchapter\b/i.test(label) ? `Chapter ${numberText(number)} - ${label}` : `Chapter ${numberText(number)}`;
      const chapter = { id: cid, name, number };
      const time = timeOf(c.created_at);
      if (time !== undefined) chapter.time = time;
      if (Number(c.coins) > 0) chapter.name += ' (Locked)';
      chapters.push(chapter);
    });
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const id = oneLine(chapterId);
    if (!id) throw new Error('Arven Toons: unknown chapter');
    const body = await this.json(`/chapters/${encodeURIComponent(id)}`);
    const pages = (Array.isArray(body && body.images) ? body.images : []).map((p) => pictureUrl(p)).filter(Boolean);
    if (!pages.length) throw new Error('Arven Toons has no pages for this chapter');
    return { id, mangaId: oneLine(mangaId) || oneLine(body && body.work_id), pages };
  }
}

module.exports = { Source };
