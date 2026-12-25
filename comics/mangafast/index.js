const SITE = 'https://mangafast.to';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', sort: 'latest' },
  { id: 'added', name: 'Recently Added', sort: 'added' },
  { id: 'views', name: 'Most Viewed', sort: 'views' },
  { id: 'follows', name: 'Most Followed', sort: 'follows' },
  { id: 'rating', name: 'Highest Rated', sort: 'rating' },
  { id: 'title', name: 'Title (A–Z)', sort: 'title' },
  { id: 'title_desc', name: 'Title (Z–A)', sort: 'title_desc' },
];

const OPTION_TAGS = [
  ['type:manga', 'Type: Manga'], ['type:manhwa', 'Type: Manhwa'], ['type:manhua', 'Type: Manhua'], ['type:other', 'Type: Other'],
  ['status:ongoing', 'Status: Ongoing'], ['status:completed', 'Status: Completed'], ['status:hiatus', 'Status: Hiatus'],
  ['status:canceled', 'Status: Canceled'], ['status:upcoming', 'Status: Upcoming'],
  ['demo:shounen', 'Demographic: Shounen'], ['demo:shoujo', 'Demographic: Shoujo'], ['demo:seinen', 'Demographic: Seinen'], ['demo:josei', 'Demographic: Josei'],
  ['rating:safe', 'Rating: Safe'], ['rating:suggestive', 'Rating: Suggestive'], ['rating:erotica', 'Rating: Erotica'], ['rating:pornographic', 'Rating: Pornographic'],
];

function clean(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
}

function absolute(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return u.startsWith('//') ? `https:${u}` : u.startsWith('/') ? `${SITE}${u}` : `${SITE}/${u}`;
}

function slugOf(href) {
  const m = /\/manga\/([^/?#]+)\/?/i.exec(String(href || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

function statusOf(text) {
  const s = String(text || '').toLowerCase();
  if (s.includes('ongoing')) return 'ONGOING';
  if (s.includes('complet')) return 'COMPLETED';
  if (s.includes('hiatus')) return 'HIATUS';
  if (s.includes('cancel')) return 'CANCELLED';
  return 'UNKNOWN';
}

function ageOfBadge(cls) {
  const c = String(cls || '');
  if (/is-pornographic|is-erotica/.test(c)) return 18;
  if (/is-suggestive/.test(c)) return 16;
  return 0;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({ rateLimit: { requestsPerSecond: 6 } });
    this.pages = new Map();
    this.ratings = null;
    this.tagList = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async html(url) {
    const hit = this.pages.get(url);
    if (hit && Date.now() - hit.at < 300000) return hit.html;
    let response = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html' } }));
      } catch (e) {
        if (e && (e.kind === 'challenge' || e.kind === 'blocked')) throw e;
        if (attempt) throw e;
        continue;
      }
      if (response.status < 500 && response.status !== 429) break;
    }
    if (response.status === 404) return '';
    if (response.status < 200 || response.status >= 300) throw new Error(`MangaFast: HTTP ${response.status}`);
    const html = String(response.data || '');
    this.pages.set(url, { at: Date.now(), html });
    if (this.pages.size > 40) this.pages.delete(this.pages.keys().next().value);
    return html;
  }

  cards(html) {
    const $ = cheerio.load(html);
    const out = [];
    $('article.manga-card').each((_, el) => {
      const item = $(el);
      const link = item.find('a.manga-title').first();
      const slug = slugOf(link.attr('href'));
      const title = clean(link.text()) || clean(item.find('img.manga-thumb').attr('alt'));
      if (!slug || !title) return;
      const meta = item.find('.archive-list-meta span').map((__, s) => clean($(s).text())).get();
      out.push({
        slug,
        title,
        image: absolute(item.find('img.manga-thumb').attr('src')),
        kind: meta.find((m) => /^(MANGA|MANHWA|MANHUA|OTHER)$/i.test(m)) || '',
        status: meta.find((m) => /^(ONGOING|COMPLETED|HIATUS|CANCELED|CANCELLED|UPCOMING)$/i.test(m)) || '',
      });
    });
    const hasNext = $('nav.pagination a[aria-label="Next page"]').length > 0;
    return { cards: out, hasNext };
  }

  async ratingMap() {
    if (this.ratings && Date.now() - this.ratings.at < 1800000) return this.ratings.map;
    const map = new Map();
    const sets = [['suggestive', 16], ['erotica,pornographic', 18]];
    for (const [rating, age] of sets) {
      const first = await this.html(`${SITE}/browse/?content_rating=${rating}`);
      let last = 1;
      const re = /\/browse\/page\/(\d+)\//g;
      let m = re.exec(first);
      while (m) {
        last = Math.max(last, parseInt(m[1], 10));
        m = re.exec(first);
      }
      const rest = [];
      for (let p = 2; p <= Math.min(last, 12); p++) rest.push(this.html(`${SITE}/browse/page/${p}/?content_rating=${rating}`));
      const htmls = [first].concat(await Promise.all(rest));
      for (const h of htmls) for (const c of this.cards(h).cards) if (!map.has(c.slug) || map.get(c.slug) < age) map.set(c.slug, age);
    }
    this.ratings = { at: Date.now(), map };
    return map;
  }

  card(c, ratings) {
    const row = { mangaId: c.slug, title: c.title, image: c.image, webURL: `${SITE}/manga/${encodeURIComponent(c.slug)}/`, medium: 'comics' };
    if (ratings && ratings.has(c.slug)) row.ageRating = ratings.get(c.slug);
    else if (ratings) row.ageRating = 0;
    return row;
  }

  async getSearchTags() {
    if (this.tagList) return this.tagList;
    const html = await this.html(`${SITE}/browse/`);
    const $ = cheerio.load(html);
    const seen = new Set();
    const genres = [];
    $('.fdrop[data-filter-group="genres"] .fdrop-check').each((_, el) => {
      const id = String($(el).attr('data-term-id') || '').trim();
      const name = clean($(el).text());
      if (!id || !name || seen.has(id)) return;
      seen.add(id);
      genres.push({ id: `genre:${id}`, label: name });
    });
    this.tagList = genres.concat(OPTION_TAGS.map((t) => ({ id: t[0], label: t[1] })));
    return this.tagList;
  }

  params(request) {
    const include = { genres_in: [], type: [], status: [], demos: [], content_rating: [] };
    const exclude = { genres_ex: [] };
    const list = (request && Array.isArray(request.includedTags) ? request.includedTags : []).concat();
    for (const tag of list) {
      const id = String(tag && typeof tag === 'object' ? (tag.id !== undefined ? tag.id : tag.label) : tag || '');
      const m = /^(genre|type|status|demo|rating):(.+)$/.exec(id);
      if (!m) continue;
      if (m[1] === 'genre') include.genres_in.push(m[2]);
      else if (m[1] === 'type') include.type.push(m[2]);
      else if (m[1] === 'status') include.status.push(m[2]);
      else if (m[1] === 'demo') include.demos.push(m[2]);
      else include.content_rating.push(m[2]);
    }
    const excluded = request && Array.isArray(request.excludedTags) ? request.excludedTags : [];
    for (const tag of excluded) {
      const id = String(tag && typeof tag === 'object' ? (tag.id !== undefined ? tag.id : tag.label) : tag || '');
      const m = /^genre:(.+)$/.exec(id);
      if (m) exclude.genres_ex.push(m[1]);
    }
    const out = [];
    for (const k of Object.keys(include)) if (include[k].length) out.push(`${k}=${encodeURIComponent(include[k].join(','))}`);
    for (const k of Object.keys(exclude)) if (exclude[k].length) out.push(`${k}=${encodeURIComponent(exclude[k].join(','))}`);
    return out.join('&');
  }

  async getSearchResults(request, metadata) {
    if (request && request.medium === 'novel') return { results: [] };
    const page = Math.max(1, (metadata && parseInt(metadata.page, 10)) || 1);
    const query = clean(request && request.title);
    const feed = FEEDS.find((f) => f.id === (request && request.feed)) || FEEDS[0];
    const parts = [];
    if (query) parts.push(`q=${encodeURIComponent(query)}`);
    if (feed.sort !== 'latest') parts.push(`sort=${feed.sort}`);
    const extra = this.params(request);
    if (extra) parts.push(extra);
    const url = `${SITE}/browse/${page > 1 ? `page/${page}/` : ''}${parts.length ? `?${parts.join('&')}` : ''}`;
    const [html, ratings] = await Promise.all([this.html(url), this.ratingMap().catch(() => null)]);
    const listed = this.cards(html);
    return {
      results: listed.cards.map((c) => this.card(c, ratings)),
      metadata: listed.hasNext && listed.cards.length ? { page: page + 1 } : undefined,
    };
  }

  async titlePage(mangaId) {
    const slug = String(mangaId || '').trim();
    if (!/^[^/?#\s]+$/.test(slug)) throw new Error('MangaFast: unknown title id ' + mangaId);
    const html = await this.html(`${SITE}/manga/${encodeURIComponent(slug)}/`);
    if (!html) throw new Error('MangaFast: this title is gone (HTTP 404)');
    return { html, $: cheerio.load(html), slug };
  }

  async getMangaDetails(mangaId) {
    const { html, $, slug } = await this.titlePage(mangaId);
    const title = clean($('h1.detail-heading').first().text());
    if (!title) throw new Error('MangaFast: this page is not a title');
    let ld = null;
    $('script[type="application/ld+json"]').each((_, el) => {
      if (ld) return;
      try {
        const parsed = JSON.parse($(el).text());
        const graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
        ld = graph.find((g) => g && Array.isArray(g.genre)) || null;
      } catch (e) {
        ld = null;
      }
    });
    const badges = $('.detail-desktop-badges .detail-badge').map((_, b) => clean($(b).text())).get();
    const status = statusOf($('.detail-badge-status').first().text());
    const authors = $('.detail-credit-group')
      .map((_, g) => ({ label: clean($(g).find('.detail-credit-label').text()), names: $(g).find('.meta-link').map((__, a) => clean($(a).text())).get() }))
      .get();
    const author = (authors.find((a) => /story|author/i.test(a.label)) || authors[0] || { names: [] }).names.join(', ');
    const artist = (authors.find((a) => /art/i.test(a.label)) || { names: [] }).names.join(', ');
    const tags = (ld && ld.genre ? ld.genre : $('.genre-tag span').map((_, s) => clean($(s).text())).get()).map(clean).filter(Boolean);
    const kind = badges.find((b) => /^(Manga|Manhwa|Manhua|Other)$/i.test(b));
    if (kind && tags.indexOf(kind) < 0) tags.push(kind);
    const cover = $('img.detail-cover').first().attr('src');
    const info = {
      title,
      image: (ld && ld.image) || absolute(cover),
      desc: clean($('#detailSynopsis').text()) || undefined,
      status,
      completed: status === 'COMPLETED',
      tags,
      webURL: `${SITE}/manga/${encodeURIComponent(slug)}/`,
      medium: 'comics',
      ageRating: ageOfBadge($('.detail-badge-rating').first().attr('class')),
    };
    if (author) info.author = author;
    if (artist) info.artist = artist;
    void html;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const { $, slug } = await this.titlePage(mangaId);
    const out = [];
    const seen = new Set();
    $('ul.chapters-list li.chapter-item').each((_, li) => {
      const item = $(li);
      const href = String(item.find('a.chapter-link').first().attr('href') || '');
      const m = /\/(chapter-[^/?#]+)\/?$/i.exec(href);
      if (!m || seen.has(m[1])) return;
      seen.add(m[1]);
      const number = parseFloat(String(item.attr('data-cnum') || '').replace(',', '.'));
      const stamp = Date.parse(item.find('time.chapter-time').attr('datetime') || '');
      const label = clean(item.find('a.chapter-link').first().text()) || m[1];
      out.push({
        id: m[1],
        chapterId: m[1],
        name: label.replace(/^Ch\./i, 'Chapter '),
        number: Number.isFinite(number) ? number : out.length + 1,
        time: Number.isFinite(stamp) ? stamp : undefined,
      });
    });
    void slug;
    return out.reverse();
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = String(mangaId || '').trim();
    const chapter = String(chapterId || '').trim();
    if (!/^chapter-[^/?#\s]+$/i.test(chapter)) throw new Error('MangaFast: unknown chapter id ' + chapterId);
    const html = await this.html(`${SITE}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chapter)}/`);
    if (!html) throw new Error('MangaFast: this chapter is gone (HTTP 404)');
    const $ = cheerio.load(html);
    const pages = $('img.reader-page-img')
      .map((_, img) => absolute($(img).attr('src') || $(img).attr('data-src')))
      .get()
      .filter(Boolean);
    if (!pages.length) throw new Error('MangaFast: this chapter has no pages');
    return { id: chapter, mangaId: slug, pages };
  }
}

module.exports = { Source };
