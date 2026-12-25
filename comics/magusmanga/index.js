const SITE = 'https://magustoon.org';
const API = 'https://api.magustoon.org/api/v1';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const PER_PAGE = 50;
const CHAPTERS_PER_PAGE = 100;

const FEEDS = [
  { id: 'latest', name: 'Latest Updates' },
  { id: 'popular', name: 'Most Popular' },
  { id: 'newest', name: 'Newly Added' },
  { id: 'alphabetical', name: 'A-Z' },
];

const BLOCKED_GENRES = new Set(['shotacon', 'shota', 'lolicon', 'loli']);

const ADULT_GENRE = /^(adult|hentai|smut|erotica|nsfw|18\+|mature romance|sexual content)$/i;
const SUGGESTIVE_GENRE = /^(mature|ecchi|borderline h)$/i;

function blockedKey(value) {
  return String(value === undefined || value === null ? '' : value)
    .toLowerCase()
    .replace(/[\s-]+/g, '');
}

function isBlockedGenre(genre) {
  if (typeof genre === 'string') return BLOCKED_GENRES.has(blockedKey(genre));
  return !!genre && (BLOCKED_GENRES.has(blockedKey(genre.name)) || BLOCKED_GENRES.has(blockedKey(genre.slug)));
}

function hasBlockedGenre(list) {
  return Array.isArray(list) && list.some(isBlockedGenre);
}

function cleanText(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function creditName(value) {
  const text = cleanText(value);
  return /^(-+|n\/a|unknown|none|\?)$/i.test(text) ? '' : text;
}

function descriptionText(raw) {
  if (!raw) return '';
  const frag = cheerio.load(`<div id="mgs-root">${raw}</div>`);
  frag('br').replaceWith('\n');
  const root = frag('#mgs-root');
  const paragraphs = root.find('> p');
  let text;
  if (paragraphs.length > 0) {
    const parts = [];
    paragraphs.each((_, el) => {
      const t = frag(el).text().replace(/[ \t]+/g, ' ').trim();
      if (t) parts.push(t);
    });
    text = parts.join('\n\n');
  } else {
    text = root.text();
  }
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function mapStatus(status) {
  const s = (status || '').toUpperCase();
  if (s === 'ONGOING') return 'ONGOING';
  if (s === 'COMPLETED') return 'COMPLETED';
  if (s === 'HIATUS') return 'HIATUS';
  if (s === 'DROPPED' || s === 'CANCELLED') return 'CANCELLED';
  return 'UNKNOWN';
}

function ageRatingOf(tags) {
  if (tags.some((t) => ADULT_GENRE.test(t))) return 18;
  if (tags.some((t) => SUGGESTIVE_GENRE.test(t))) return 16;
  return undefined;
}

function countdown(ms) {
  if (ms <= 60000) return 'moments';
  const minutes = Math.floor(ms / 60000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  return h > 0 ? `${h}h` : `${m}m`;
}

function chapterDisplayName(ch) {
  const base = cleanText(ch.title) || `Chapter ${ch.number}`;
  if (!ch.requiresPurchase) return base;
  const unlock = ch.becameFreeAt ? Date.parse(ch.becameFreeAt) : NaN;
  if (!Number.isNaN(unlock) && unlock > Date.now()) return `${base} (Locked, unlocks in ${countdown(unlock - Date.now())})`;
  if (typeof ch.price === 'number' && ch.price > 0) return `${base} (Locked, ${ch.price} coins)`;
  return `${base} (Locked)`;
}

function toManga(item) {
  const manga = {
    mangaId: item.slug,
    title: cleanText(item.title) || item.slug,
    image: item.cover || '',
    webURL: `${SITE}/series/${item.slug}`,
    medium: 'comics',
    referer: SITE + '/',
  };
  if (typeof item.avgRating === 'number' && item.avgRating > 0) manga.rating = item.avgRating;
  if (mapStatus(item.status) === 'COMPLETED') manga.completed = true;
  return manga;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    try {
      const genres = await this.json(`${API}/series/genres`);
      const seen = new Set();
      const tags = [];
      (Array.isArray(genres) ? genres : []).forEach((g) => {
        if (!g || !g.slug || isBlockedGenre(g)) return;
        const label = cleanText(g.name);
        if (!label || seen.has(g.slug)) return;
        seen.add(g.slug);
        tags.push({ id: g.slug, label });
      });
      return tags;
    } catch (e) {
      console.error('Magus Manga getSearchTags failed: ' + (e && e.message));
      return [];
    }
  }

  async getSearchResults(request, metadata) {
    if (request && request.medium === 'novel') return { results: [] };
    const page = (metadata && metadata.page) || 1;
    const query = ((request && request.title) || '').trim();
    const included = ((request && request.includedTags) || []).filter(Boolean);
    if (included.some((t) => isBlockedGenre(String(t.id)) || isBlockedGenre(t.label) || isBlockedGenre(t.name))) {
      return { results: [], metadata: undefined };
    }
    const params = [`page=${page}`, `perPage=${PER_PAGE}`];
    const genres = included.map((t) => t.id).filter(Boolean);
    if (genres.length > 0) params.push(`genres=${encodeURIComponent(genres.join(','))}`);

    let path;
    if (query) {
      if (query.length < 2) return { results: [], metadata: undefined };
      params.push(`q=${encodeURIComponent(query)}`);
      path = '/series/search';
    } else {
      const feedId = (request && request.feed) || FEEDS[0].id;
      const feed = FEEDS.find((f) => f.id === feedId) || FEEDS[0];
      params.push(`sort=${feed.id}`);
      path = '/series';
    }

    const json = await this.json(`${API}${path}?${params.join('&')}`);
    const rows = (json && json.data) || [];
    const results = rows
      .filter((item) => item && item.slug && item.type !== 'NOVEL' && !item.redirectUrl)
      .map(toManga);
    return { results, metadata: json && json.next ? { page: json.next } : undefined };
  }

  async getMangaDetails(mangaId) {
    const post = await this.series(mangaId);
    const tags = (post.genres || []).map((g) => cleanText(g && g.name)).filter(Boolean);
    const credits = [];
    [post.author, post.artist].forEach((value) => {
      const name = creditName(value);
      if (name && credits.indexOf(name) === -1) credits.push(name);
    });
    const status = mapStatus(post.status);
    const info = {
      title: cleanText(post.title) || mangaId,
      image: post.cover || '',
      desc: descriptionText(post.description) || cleanText(post.alternativeTitles) || cleanText(post.title),
      status,
      tags,
      webURL: `${SITE}/series/${encodeURIComponent(mangaId)}`,
      medium: 'comics',
      referer: SITE + '/',
    };
    if (credits.length > 0) info.author = credits.join(' / ');
    if (status === 'COMPLETED') info.completed = true;
    const age = ageRatingOf(tags);
    if (age) info.ageRating = age;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const base = `${API}/series/${encodeURIComponent(mangaId)}/chapters?perPage=${CHAPTERS_PER_PAGE}`;
    await this.series(mangaId);
    const first = await this.json(`${base}&page=1`);
    if (!first || !Array.isArray(first.data)) throw new Error(`No chapter list in the response for ${mangaId}`);
    let rows = first.data.slice();
    const pages = Math.min(first.totalPages || 1, 60);
    for (let from = 2; from <= pages; from += 4) {
      const batch = [];
      for (let p = from; p < from + 4 && p <= pages; p++) batch.push(this.json(`${base}&page=${p}`));
      (await Promise.all(batch)).forEach((json) => {
        if (!json || !Array.isArray(json.data)) throw new Error(`A page of the chapter list for ${mangaId} did not load`);
        rows = rows.concat(json.data);
      });
    }
    const seen = new Set();
    const chapters = rows
      .filter((ch) => ch && ch.slug && !seen.has(ch.slug) && seen.add(ch.slug))
      .map((ch) => {
        const chapter = {
          id: ch.slug,
          chapterId: ch.slug,
          name: chapterDisplayName(ch),
          number: typeof ch.number === 'number' ? ch.number : parseFloat(ch.number) || 0,
        };
        const time = Date.parse(ch.createdAt);
        if (!Number.isNaN(time)) chapter.time = time;
        return chapter;
      });
    chapters.sort((a, b) => a.number - b.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    await this.series(mangaId);
    const json = await this.json(`${API}/series/${encodeURIComponent(mangaId)}/chapters/${encodeURIComponent(chapterId)}`);
    const images = ((json && json.images) || [])
      .filter((img) => img && /^https?:\/\//.test(String(img.url || '')))
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    if (images.length === 0) {
      if (json && json.requiresPurchase) {
        const price = typeof json.price === 'number' && json.price > 0 ? ` (${json.price} coins)` : '';
        throw new Error(`Magus Manga: this chapter needs coins on the site${price}, so it can only be read there`);
      }
      throw new Error('Magus Manga: no pages for this chapter (not published yet)');
    }
    return { id: chapterId, mangaId, pages: images.map((img) => img.url), referer: SITE + '/' };
  }

  async series(mangaId) {
    const post = await this.json(`${API}/series/${encodeURIComponent(mangaId)}`);
    if (!post || post.id === undefined || post.id === null) throw new Error(`Could not find series data for ${mangaId}`);
    if (hasBlockedGenre(post.genres)) throw new Error('title not available');
    return post;
  }

  async json(url) {
    const request = App.createRequest({
      url,
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: 'application/json', Origin: SITE, Referer: SITE + '/' },
    });
    const response = await this.requests.schedule(request);
    if (response.status < 200 || response.status >= 300) throw new Error(`Magus Manga HTTP ${response.status} for ${url}`);
    return JSON.parse(response.data);
  }
}

module.exports = { Source };
