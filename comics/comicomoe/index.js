const SITE = 'https://comico.moe';
const API = SITE + '/api';
const UA = 'BoundlessReader/1.0 (+https://inkstone.web.app)';
const PAGE = 30;
const WINDOW = 10000;
const MAX_CHAPTER_PAGES = 200;

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', sort: 'latest' },
  { id: 'popular', name: 'Most Popular', sort: 'popular' },
  { id: 'az', name: 'A to Z', sort: 'title' },
];

const SKIP_TAG_IDS = ['2d1f5d56-a1e5-4d0d-a961-2193588b08ec', 'ddefd648-5140-4e5f-ba18-4eca4071d19b'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS', cancelled: 'CANCELLED', canceled: 'CANCELLED' };

function qs(params) {
  const parts = [];
  Object.keys(params).forEach((k) => {
    const v = params[k];
    if (v === undefined || v === null || v === '') return;
    (Array.isArray(v) ? v : [v]).forEach((one) => parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(one))}`));
  });
  return parts.join('&');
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

function tagNames(tags) {
  return (Array.isArray(tags) ? tags : [])
    .filter((t) => t && t.group !== 'content')
    .map((t) => oneLine(t.name))
    .filter(Boolean);
}

function ageOf(t) {
  const rating = String((t && t.contentRating) || '').toLowerCase();
  const names = (Array.isArray(t && t.tags) ? t.tags : []).map((x) => String((x && x.name) || '').toLowerCase());
  if (rating === 'erotica' || rating === 'pornographic' || names.indexOf('sexual violence') >= 0) return 18;
  if (rating === 'suggestive' || names.indexOf('ecchi') >= 0 || names.indexOf('mature') >= 0 || names.indexOf('incest') >= 0) return 16;
  return 0;
}

function card(it) {
  return {
    mangaId: String(it.id),
    title: oneLine(it.title),
    image: absolute(it.coverUrl),
    medium: 'comics',
    ageRating: ageOf(it),
    tags: tagNames(it.tags),
  };
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({ rateLimit: { requestsPerMinute: 100 } });
    this.tagList = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async api(path, query) {
    const url = API + path + (query ? '?' + qs(query) : '');
    const response = await this.requests.schedule(App.createRequest({
      url,
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    }));
    if (response.status === 404) throw new Error('comico.moe: not found (HTTP 404)');
    if (response.status < 200 || response.status >= 300) throw new Error(`comico.moe: HTTP ${response.status}`);
    try {
      return JSON.parse(response.data);
    } catch (e) {
      throw new Error('comico.moe answered something that is not JSON');
    }
  }

  async getSearchTags() {
    if (!this.tagList) {
      const list = await this.api('/tags');
      if (!Array.isArray(list)) throw new Error('comico.moe answered a tag list in a form this extension does not know');
      this.tagList = list
        .filter((t) => t && t.id && (t.group === 'genre' || t.group === 'theme') && SKIP_TAG_IDS.indexOf(t.id) < 0)
        .map((t) => ({ id: String(t.id), label: oneLine(t.name) }));
    }
    return this.tagList;
  }

  async tagIdsFrom(included) {
    const picked = Array.isArray(included) ? included : [];
    const ids = [];
    let table = null;
    for (const t of picked) {
      const raw = t && typeof t === 'object' ? (t.id || t.label) : t;
      const text = oneLine(raw);
      if (!text) continue;
      if (UUID.test(text)) {
        ids.push(text);
        continue;
      }
      if (!table) table = await this.getSearchTags();
      const hit = table.find((x) => x.label.toLowerCase() === text.toLowerCase());
      if (hit) ids.push(hit.id);
    }
    return ids;
  }

  async getSearchResults(request, metadata) {
    const r = request || {};
    const query = oneLine(r.title);
    const feed = FEEDS.find((f) => f.id === r.feed) || FEEDS[0];
    const tags = await this.tagIdsFrom(r.includedTags);
    const offset = metadata && Number(metadata.offset) > 0 ? Math.floor(Number(metadata.offset)) : 0;
    const data = await this.api('/manga', {
      limit: PAGE,
      offset,
      sort: query ? 'relevance' : feed.sort,
      q: query,
      tags,
    });
    const items = Array.isArray(data && data.items) ? data.items : [];
    const results = items.filter((it) => it && it.id && oneLine(it.title)).map(card);
    const total = Math.min(Number(data && data.total) || 0, WINDOW);
    const next = offset + PAGE;
    const more = items.length > 0 && next < total;
    return { results, metadata: more ? { offset: next } : undefined };
  }

  async getMangaDetails(mangaId) {
    const t = await this.api(`/manga/${encodeURIComponent(String(mangaId))}`);
    const authors = (Array.isArray(t.authors) ? t.authors : []).map((a) => oneLine(a && a.name)).filter(Boolean);
    const info = {
      title: oneLine(t.title),
      desc: String(t.description || '').trim(),
      status: STATUS[oneLine(t.status).toLowerCase()] || 'UNKNOWN',
      image: absolute(t.coverUrl),
      medium: 'comics',
      ageRating: ageOf(t),
      tags: tagNames(t.tags),
    };
    if (authors.length) info.author = authors.join(', ');
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const rows = [];
    let offset = 0;
    let total = Infinity;
    for (let pages = 0; offset < total && pages < MAX_CHAPTER_PAGES; pages++) {
      const page = await this.api(`/manga/${encodeURIComponent(String(mangaId))}/chapters`, { language: 'en', limit: 100, offset });
      const items = Array.isArray(page && page.items) ? page.items : [];
      total = Number(page && page.total) || 0;
      rows.push(...items);
      offset += items.length;
      if (!items.length) break;
    }
    const byNumber = new Map();
    for (const r of rows) {
      if (!r || !r.id || r.externalUrl || !(Number(r.pageCount) > 0)) continue;
      const number = Number(r.number);
      const key = Number.isFinite(number) ? number : 0;
      if (!byNumber.has(key)) byNumber.set(key, []);
      byNumber.get(key).push(r);
    }
    const chapters = [];
    for (const [number, versions] of byNumber) {
      const most = Math.max.apply(null, versions.map((v) => Number(v.pageCount) || 0));
      const keep = versions
        .filter((v) => (Number(v.pageCount) || 0) >= most * 0.6)
        .sort((a, b) => (Date.parse(a.publishedAt) || 0) - (Date.parse(b.publishedAt) || 0) || (a.id < b.id ? -1 : 1))[0];
      const title = oneLine(keep.title);
      const plain = !title || title.toLowerCase() === `chapter ${number}`;
      const row = {
        id: String(keep.id),
        name: plain ? `Chapter ${number}` : `Chapter ${number} - ${title}`,
        number,
      };
      const group = oneLine(keep.scanlationGroup);
      if (group) row.group = group;
      const volume = oneLine(keep.volume);
      if (volume && volume !== '0') row.volume = volume;
      const time = Date.parse(keep.publishedAt);
      if (Number.isFinite(time)) row.time = time;
      chapters.push(row);
    }
    if (!chapters.length) throw new Error('comico.moe has no readable English chapters for this title');
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const id = String(chapterId);
    if (!UUID.test(id)) throw new Error('comico.moe: unknown chapter id');
    const access = await this.api(`/reader/access/${id}`);
    const token = access && access.token;
    if (typeof token !== 'string' || !token) throw new Error('comico.moe did not give a reader token for this chapter');
    let session = null;
    let lastError = null;
    for (const method of ['all', 'api', 'direct']) {
      try {
        session = await this.openSession(id, token, method);
        if (session) break;
      } catch (e) {
        lastError = e;
      }
    }
    if (!session) throw lastError || new Error('comico.moe could not open this chapter');
    const pages = session.pages.map((p) => absolute(p)).filter(Boolean);
    if (!pages.length) throw new Error('comico.moe gave no page addresses for this chapter');
    return { id, mangaId: String(mangaId), pages };
  }

  async openSession(id, token, method) {
    const response = await this.requests.schedule(App.createRequest({
      url: `${API}/reader/chapters/${id}/open?${qs({ d: token })}`,
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxyMethod: method }),
    }));
    if (response.status < 200 || response.status >= 300) throw new Error(`comico.moe: reader HTTP ${response.status}`);
    let data = null;
    try {
      data = JSON.parse(response.data);
    } catch (e) {
      throw new Error('comico.moe answered the reader in a form this extension does not know');
    }
    if (!data || !Array.isArray(data.pages) || !data.pages.length) return null;
    return data;
  }
}

module.exports = { Source };
