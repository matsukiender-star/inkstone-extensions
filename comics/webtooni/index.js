const SITE = 'https://webtooni.net';
const IMG = 'https://hcgcontent.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'ranking', name: 'Ranking', path: '/en/ranking' },
  { id: 'new', name: 'New', path: '/en/new' },
  { id: 'ongoing', name: 'Ongoing', path: '/en/ongoing' },
  { id: 'completed', name: 'Completed', path: '/en/completed' },
];

const GENRES = ['Action', 'BL', 'Cheating', 'College', 'Drama', 'Fantasy', 'Harem', 'Historical', 'Horror_Thriller', 'In-Law', 'Isekai', 'MILF', 'Office', 'Romance',
  'School_Life', 'Slice_of_Life', 'Supernatural', 'Uncensored', 'Vanilla'];
const GENRE_NAMES = { Horror_Thriller: 'Horror/Thriller', School_Life: 'School Life', Slice_of_Life: 'Slice of Life', BL: 'BL', MILF: 'MILF' };

const LOOKUP_AT_ONCE = 6;

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function decodeEntities(text) {
  return oneLine(String(text || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
}

function absolute(url) {
  const s = oneLine(url);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.charAt(0) === '/') return s.indexOf('/hcm-thumbnails/') >= 0 ? IMG + s : SITE + s;
  return `${SITE}/${s}`;
}

function ratingOf(rec) {
  const categories = (Array.isArray(rec && rec.category) ? rec.category : []).map((c) => oneLine(c).toLowerCase());
  const tags = (Array.isArray(rec && rec.tags) ? rec.tags : []).map((t) => oneLine(t));
  const adult = rec.is_18_plus === '18+' || tags.indexOf('18+') >= 0 || Number(rec.is_uncensored) === 1 || categories.indexOf('uncensored') >= 0;
  if (adult) return 18;
  if (categories.indexOf('milf') >= 0 || categories.indexOf('vanilla') >= 0) return 16;
  return 0;
}

function genreLabel(name) {
  return GENRE_NAMES[name] || name;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.labels = new Map();
    this.details = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map((name) => ({ id: name, label: genreLabel(name) }));
  }

  async get(path) {
    const response = await this.requests.schedule(App.createRequest({ url: SITE + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html,application/json,*/*' } }));
    if (response.status === 404) throw new Error('Webtooni: not found (HTTP 404)');
    if (response.status < 200 || response.status >= 300) throw new Error(`Webtooni: HTTP ${response.status}`);
    return String(response.data || '');
  }

  async search(keyword) {
    const body = await this.get(`/api/complete-search?keyword=${encodeURIComponent(keyword)}`);
    try {
      const list = JSON.parse(body);
      return Array.isArray(list) ? list : [];
    } catch (e) {
      throw new Error('Webtooni answered a search in a form this extension does not know');
    }
  }

  async recordOf(name, sid) {
    if (this.labels.has(sid)) return this.labels.get(sid);
    const list = await this.search(name);
    const rec = list.find((r) => r && r.short_id === sid) || null;
    if (rec) this.labels.set(sid, rec);
    return rec;
  }

  async ratedCards(cards) {
    const out = new Array(cards.length);
    for (let i = 0; i < cards.length; i += LOOKUP_AT_ONCE) {
      const batch = cards.slice(i, i + LOOKUP_AT_ONCE);
      const records = await Promise.all(batch.map((c) => this.recordOf(c.title, c.sid).catch(() => null)));
      batch.forEach((c, j) => {
        const rec = records[j];
        out[i + j] = {
          mangaId: c.sid,
          title: c.title,
          image: c.image,
          medium: 'comics',
          ageRating: rec ? ratingOf(rec) : 18,
        };
      });
    }
    return out;
  }

  cardsOf(html) {
    const $ = cheerio.load(html);
    const out = [];
    const seen = new Set();
    $('.comicItemCon').each((_, item) => {
      const a = $(item).find('a[href]').first();
      const href = String(a.attr('href') || '');
      const m = /\/en\/([^/]+)\/([A-Za-z0-9]+)\.html/.exec(href);
      if (!m || seen.has(m[2])) return;
      seen.add(m[2]);
      const img = $(item).find('img').first();
      const title = decodeEntities(img.attr('alt') || img.attr('title') || a.text());
      if (!title) return;
      out.push({ sid: m[2], slug: m[1], title, image: absolute(img.attr('data-src') || img.attr('src')) });
    });
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const genre = included.map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t)).filter(Boolean)[0];
    if (query) {
      const list = await this.search(query);
      const results = [];
      for (const r of list) {
        if (!r || !r.short_id || !r.title) continue;
        results.push({
          mangaId: String(r.short_id),
          title: decodeEntities(r.title),
          image: absolute(r.thumb || r.cover_front),
          medium: 'comics',
          ageRating: ratingOf(r),
        });
      }
      return { results };
    }
    const path = genre ? `/en/genres/${encodeURIComponent(genre)}` : (FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0]).path;
    const page = (metadata && Number(metadata.page)) || 1;
    if (page > 1) return { results: [] };
    const html = await this.get(path);
    const results = await this.ratedCards(this.cardsOf(html));
    return { results };
  }

  async getMangaDetails(mangaId) {
    const sid = oneLine(mangaId);
    if (!/^[A-Za-z0-9]+$/.test(sid)) throw new Error('Webtooni: unknown title id');
    if (this.details.has(sid)) return this.details.get(sid);
    const html = await this.get(`/en/comic/${sid}.html`);
    const $ = cheerio.load(html);
    const pageTitle = decodeEntities((/<title>Read (.*?) - Manhwa Online/.exec(html) || [])[1] || '');
    if (!pageTitle) throw new Error('Webtooni: title not found');
    const rec = await this.recordOf(pageTitle, sid).catch(() => null);
    const tags = [];
    $('.genre_area a[href*="/en/genres/"]').each((_, a) => {
      const word = oneLine($(a).text()).replace(/^#\s*/, '');
      if (word && tags.indexOf(word) < 0) tags.push(word);
    });
    const author = oneLine($('.authorInfo').first().text());
    const desc = oneLine($('.des_area p').first().text());
    const info = {
      title: pageTitle,
      image: absolute($('meta[property="og:image"]').attr('content')),
      desc: desc || undefined,
      status: rec && rec.is_end === 'End' ? 'COMPLETED' : 'ONGOING',
      tags,
      webURL: absolute($('link[rel="canonical"]').attr('href')) || `${SITE}/en/comic/${sid}.html`,
      medium: 'comics',
      ageRating: rec ? ratingOf(rec) : 18,
    };
    if (author) info.author = author;
    const result = { mangaInfo: info };
    this.details.set(sid, result);
    return result;
  }

  async getChapters(mangaId) {
    const sid = oneLine(mangaId);
    const html = await this.get(`/en/comic/${sid}.html`);
    const $ = cheerio.load(html);
    const seen = new Map();
    $('a[href*="/episode-"]').each((_, a) => {
      const m = /\/(episode-(\d+)-([A-Za-z0-9]+))\.html/.exec(String($(a).attr('href') || ''));
      if (!m || seen.has(m[1])) return;
      seen.set(m[1], { id: m[1], chapterId: m[1], name: `Episode ${Number(m[2])}`, number: Number(m[2]) });
    });
    const chapters = [...seen.values()];
    if (!chapters.length) throw new Error('Webtooni has no episodes for this title yet');
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const sid = oneLine(mangaId);
    const chapter = oneLine(chapterId);
    if (!/^episode-\d+-[A-Za-z0-9]+$/.test(chapter)) throw new Error('Webtooni: unknown episode id ' + chapter);
    const html = await this.get(`/en/comic/${chapter}.html`);
    const $ = cheerio.load(html);
    const byIndex = new Map();
    $('img').each((_, img) => {
      const src = String($(img).attr('src') || $(img).attr('data-src') || '');
      const m = /^https?:\/\/hcgcontent\.com\/[^/]+\/(\d+)\/hcm-thumbnails\//.exec(src);
      if (!m) return;
      const index = Number(m[1]);
      if (!byIndex.has(index)) byIndex.set(index, src);
    });
    const pages = [...byIndex.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    if (!pages.length) throw new Error('Webtooni has no pages for this episode yet');
    return { id: chapter, mangaId: sid, pages };
  }
}

module.exports = { Source };
