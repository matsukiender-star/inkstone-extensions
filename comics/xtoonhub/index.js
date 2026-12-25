const SITE = 'https://xtoonhub1.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'updated', name: 'Latest Updates', sort: 1 },
  { id: 'top-all', name: 'Top All', sort: 2 },
  { id: 'top-month', name: 'Top This Month', sort: 3 },
  { id: 'top-week', name: 'Top This Week', sort: 5 },
  { id: 'chapters', name: 'Most Chapters', sort: 8 },
  { id: 'follows', name: 'Most Followed', sort: 9 },
];

const CATEGORIES = ['action', 'adult', 'adventure', 'bl', 'comedy', 'cooking', 'crime', 'demons', 'drama', 'ecchi', 'fantasy', 'fetish', 'gender-bender', 'gl', 'harem',
  'hentai', 'historical', 'horror', 'isekai', 'josei', 'magic', 'manhwa', 'martial-arts', 'mature', 'medical', 'military', 'monster-girls', 'mystery', 'office-workers',
  'psychological', 'reincarnation', 'revenge', 'romance', 'romane', 'school-life', 'sci-fi', 'seinen', 'shoujo', 'shounen', 'slice-of-life', 'smut', 'sport', 'sports',
  'supernatural', 'thriller', 'tragedy', 'uncensored', 'yaoi', 'yuri'];
const CATEGORY_NAMES = { bl: 'BL', gl: 'GL', 'sci-fi': 'Sci-Fi', 'martial-arts': 'Martial Arts', 'school-life': 'School Life', 'slice-of-life': 'Slice of Life',
  'gender-bender': 'Gender Bender', 'monster-girls': 'Monster Girls', 'office-workers': 'Office Workers', romane: 'Romance' };

const ADULT_LABELS = ['adult', 'hentai', 'smut', 'uncensored'];
const MATURE_LABELS = ['mature', 'ecchi', 'fetish'];

const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS', cancelled: 'CANCELLED', canceled: 'CANCELLED' };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function categoryName(slug) {
  return CATEGORY_NAMES[slug] || slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function ageOfLabels(labels) {
  const words = (Array.isArray(labels) ? labels : []).map((w) => oneLine(w).toLowerCase());
  if (words.some((w) => ADULT_LABELS.indexOf(w) >= 0)) return 18;
  if (words.some((w) => MATURE_LABELS.indexOf(w) >= 0)) return 16;
  return 0;
}

function absolute(url) {
  const s = oneLine(url);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' ? SITE + s : `${SITE}/${s}`;
}

function slugOf(href) {
  const m = /\/comic\/([^/?#"]+)/.exec(String(href || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

function chapterNumber(chapterSlug) {
  const m = /^chapter-(\d+(?:-\d+)?)$/.exec(chapterSlug);
  if (!m) return NaN;
  return parseFloat(m[1].replace('-', '.'));
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.details = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return CATEGORIES.map((slug) => ({ id: slug, label: categoryName(slug) }));
  }

  async page(path) {
    const response = await this.requests.schedule(App.createRequest({ url: SITE + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html,*/*' } }));
    if (response.status === 404) throw new Error('XToonHub: not found (HTTP 404)');
    if (response.status < 200 || response.status >= 300) throw new Error(`XToonHub: HTTP ${response.status}`);
    return String(response.data || '');
  }

  cardsOf(html) {
    const $ = cheerio.load(html);
    const out = [];
    const seen = new Set();
    $('.item-manga .item').each((_, item) => {
      const link = $(item).find('a.title-manga').first();
      const box = link.attr('data-box');
      const href = link.attr('href') || $(item).find('.image-item a').first().attr('href');
      const slug = slugOf(href);
      if (!slug || seen.has(slug)) return;
      seen.add(slug);
      const title = oneLine(link.text() || $(item).find('.image-item a').first().attr('title'));
      const img = $(item).find('img').first();
      const image = absolute(img.attr('data-original') || img.attr('data-src') || img.attr('src'));
      let labels = null;
      if (box) {
        const para = $(box).find('p').filter((_, p) => oneLine($(p).find('label').text()) === 'Categories:').first();
        if (para.length) labels = oneLine(para.text()).replace(/^Categories:\s*/, '').split(',').map((w) => oneLine(w).toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
      }
      out.push({ slug, title, image, labels });
    });
    return out;
  }

  hasNext(html, page) {
    const $ = cheerio.load(html);
    const exact = new RegExp(`[?&]page=${page + 1}$`);
    return $('a[href]').filter((_, a) => exact.test(String($(a).attr('href')))).length > 0;
  }

  async ratedCards(cards) {
    const out = [];
    for (const c of cards) {
      let labels = c.labels;
      if (!labels) {
        const info = await this.getMangaDetails(c.slug).catch(() => null);
        labels = info ? info.mangaInfo.tags.map((t) => t.toLowerCase().replace(/\s+/g, '-')) : [];
      }
      out.push({ mangaId: c.slug, title: c.title, image: c.image, medium: 'comics', ageRating: ageOfLabels(labels) });
    }
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const page = (metadata && Number(metadata.page)) || 1;
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const genre = included.map((t) => oneLine(t && typeof t === 'object' ? t.id || t.label : t)).filter(Boolean)[0];
    let path;
    if (query) {
      path = `/search?keyword=${encodeURIComponent(query)}&page=${page}`;
    } else if (genre) {
      path = `/search/${encodeURIComponent(genre)}?page=${page}`;
    } else {
      const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
      path = `/search?sort=${feed.sort}&page=${page}`;
    }
    const html = await this.page(path);
    const cards = this.cardsOf(html);
    const results = await this.ratedCards(cards);
    const more = cards.length > 0 && this.hasNext(html, page);
    return { results, metadata: more ? { page: page + 1 } : undefined };
  }

  async getMangaDetails(mangaId) {
    const slug = oneLine(mangaId);
    if (!slug) throw new Error('XToonHub: no title id');
    if (this.details.has(slug)) return this.details.get(slug);
    const html = await this.page(`/comic/${encodeURIComponent(slug)}`);
    const $ = cheerio.load(html);
    const title = oneLine($('h1').first().text());
    if (!title) throw new Error('XToonHub: title not found');
    const labels = [];
    $('li.category a').each((_, a) => {
      const word = (/\/search\/([^/?#"]+)/.exec($(a).attr('href') || '') || [])[1];
      if (word) labels.push(decodeURIComponent(word));
    });
    const author = oneLine($('li.author .detail-info').first().text());
    const statusWord = oneLine($('li.status .label').first().text()).toLowerCase();
    const desc = oneLine($('.detail-summary').first().text());
    const info = {
      title,
      image: absolute($('meta[property="og:image"]').attr('content')),
      desc: desc || undefined,
      status: STATUS[statusWord] || 'UNKNOWN',
      tags: labels.map(categoryName),
      webURL: `${SITE}/comic/${slug}`,
      medium: 'comics',
      ageRating: ageOfLabels(labels),
    };
    if (author) info.author = author;
    const result = { mangaInfo: info };
    this.details.set(slug, result);
    return result;
  }

  async getChapters(mangaId) {
    const slug = oneLine(mangaId);
    const html = await this.page(`/comic/${encodeURIComponent(slug)}`);
    const $ = cheerio.load(html);
    const prefix = `/comic/${slug}/`;
    const seen = new Map();
    $('#list-chapter-dt a[href]').each((_, a) => {
      const href = String($(a).attr('href') || '');
      const i = href.indexOf(prefix);
      if (i < 0) return;
      const chapterSlug = decodeURIComponent(href.slice(i + prefix.length).split(/[?#]/)[0]);
      const number = chapterNumber(chapterSlug);
      if (!chapterSlug || !Number.isFinite(number) || seen.has(chapterSlug)) return;
      const name = oneLine($(a).text()) || `Chapter ${number}`;
      seen.set(chapterSlug, { id: chapterSlug, chapterId: chapterSlug, name, number });
    });
    const chapters = [...seen.values()];
    if (!chapters.length) throw new Error('XToonHub has no chapters for this title yet');
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = oneLine(mangaId);
    const chapter = oneLine(chapterId);
    if (!/^chapter-\d+(?:-\d+)?$/.test(chapter)) throw new Error('XToonHub: unknown chapter id ' + chapter);
    const html = await this.page(`/comic/${encodeURIComponent(slug)}/${encodeURIComponent(chapter)}`);
    const $ = cheerio.load(html);
    const pages = [];
    const seen = new Set();
    $('.page-chapter img[data-src]').each((_, img) => {
      const src = String($(img).attr('data-src') || '');
      if (!/^https?:\/\//i.test(src) || seen.has(src)) return;
      seen.add(src);
      pages.push(absolute(src));
    });
    if (!pages.length) throw new Error('XToonHub has no pages for this chapter yet');
    return { id: chapter, mangaId: slug, pages };
  }
}

module.exports = { Source };
