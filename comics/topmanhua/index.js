const SITE = 'https://manhuatop.org';
const CHAPTERS_PER_PAGE = 50;

const FEEDS = [
  { id: 'latest', name: 'Latest Update', sort: 'latest_update' },
  { id: 'newest', name: 'Newest', sort: 'newest' },
  { id: 'views', name: 'Most Viewed', sort: 'views' },
  { id: 'rating', name: 'Highest Rated', sort: 'rating' },
  { id: 'trending', name: 'Trending This Week', sort: 'trending-week' },
  { id: 'title', name: 'Title, Z to A', sort: 'title' },
];

const ADULT_LABELS = ['adult', 'smut', 'hentai', 'erotica', '18+', '19+'];
const MATURE_LABELS = ['mature', 'ecchi', 'yaoi', 'yaoi (bl)', 'bl', 'boys love', 'shounen ai', 'yuri', 'yuri (gl)', 'girls love', 'gore'];

const STATUS = {
  ongoing: 'ONGOING',
  updating: 'ONGOING',
  completed: 'COMPLETED',
  end: 'COMPLETED',
  'on hold': 'HIATUS',
  'on-hold': 'HIATUS',
  hiatus: 'HIATUS',
  canceled: 'CANCELLED',
  cancelled: 'CANCELLED',
};

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function ageOf(labels) {
  const low = labels.map((l) => String(l).toLowerCase());
  if (low.some((l) => ADULT_LABELS.indexOf(l) >= 0)) return 18;
  if (low.some((l) => MATURE_LABELS.indexOf(l) >= 0)) return 16;
  return 0;
}

function sized(url, width) {
  const u = oneLine(url);
  if (u.indexOf('https://cache.manhuatop.org/images/') !== 0) return u;
  return u.replace('cache.manhuatop.org/images/', `cache.manhuatop.org/${width}/images/`);
}

function absolute(href) {
  const h = oneLine(href);
  if (!h) return '';
  if (/^https?:\/\//i.test(h)) return h;
  return h.charAt(0) === '/' ? SITE + h : `${SITE}/${h}`;
}

function slugFromHref(href) {
  const m = /\/manhua\/([^/?#]+)\/?$/.exec(String(href || ''));
  return m ? m[1] : '';
}

function chapterSlugFromHref(href) {
  const m = /\/manhua\/[^/?#]+\/([^/?#]+)\/?$/.exec(String(href || ''));
  return m ? m[1] : '';
}

function parseCards($) {
  const out = [];
  $('li.manga-card[data-card-variant="main"]').each((_, el) => {
    const card = $(el);
    const slug = slugFromHref(card.find('a.cover-link').first().attr('href'));
    if (!slug) return;
    const title = oneLine(card.find('h3').first().text() || card.find('a.cover-link').first().attr('aria-label'));
    if (!title) return;
    out.push({
      slug,
      title,
      cover: oneLine(card.find('img').first().attr('src')),
      type: oneLine(card.attr('data-manga-type')),
    });
  });
  return out;
}

function hasNextPage($) {
  return $('.load-more a').length > 0;
}

function parseTitle($, slug) {
  const title = oneLine($('h1#manga-title').first().text());
  const genres = [];
  const tagLabels = [];
  let author = [];
  let artist = [];
  $('.metadata-list > div').each((_, row) => {
    const label = oneLine($(row).find('dt').first().text()).toLowerCase();
    const names = $(row)
      .find('dd a')
      .map((__, a) => oneLine($(a).text()))
      .get()
      .filter(Boolean);
    if (label === 'genre') genres.push(...names);
    else if (label === 'tags') tagLabels.push(...names);
    else if (label === 'author') author = names;
    else if (label === 'artist') artist = names;
  });
  const cover = $('img')
    .filter((_, img) => /cover$/.test(String($(img).attr('alt') || '')))
    .first()
    .attr('src');
  const paras = $('.rich-content.synopsis p')
    .map((_, p) => oneLine($(p).text()))
    .get()
    .filter(Boolean);
  const desc = paras.length ? paras.join('\n\n') : oneLine($('.rich-content.synopsis').first().text());
  const statusText = oneLine($('.status-badge').first().text()).toLowerCase();
  const chapterMatch = /Chapters \((\d+)\)/.exec($('#detail-tab-chapters').first().text() || '');
  const labels = genres.concat(tagLabels.filter((t) => ADULT_LABELS.indexOf(t.toLowerCase()) >= 0));
  return {
    slug,
    title,
    cover: oneLine(cover),
    desc,
    genres,
    age: ageOf(labels),
    status: STATUS[statusText] || 'UNKNOWN',
    author: author.concat(artist.filter((a) => author.indexOf(a) < 0)).join(', '),
    chapterCount: chapterMatch ? Number(chapterMatch[1]) : null,
  };
}

function parseChapters($) {
  const rows = [];
  $('article.chapter-item').each((_, el) => {
    const card = $(el);
    const href = card.find('a').first().attr('href');
    const id = chapterSlugFromHref(href);
    if (!id) return;
    const name = oneLine(card.find('strong').first().text());
    const when = Date.parse(String(card.find('time').first().attr('datetime') || card.find('time').first().attr('dateTime') || ''));
    let number = NaN;
    const m = /Chapter\s+(\d+(?:\.\d+)?)/i.exec(name);
    if (m) number = Number(m[1]);
    else {
      const s = /^chapter-(\d+)(?:-(\d+))?$/.exec(id);
      if (s) number = Number(s[2] ? `${s[1]}.${s[2]}` : s[1]);
    }
    if (!Number.isFinite(number)) return;
    const uid = Number(card.attr('data-chapter-id'));
    const row = { id, chapterId: id, name: name || `Chapter ${number}`, number, uid: Number.isFinite(uid) ? uid : 0 };
    if (Number.isFinite(when)) row.time = when;
    rows.push(row);
  });
  return rows;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = [];
  for (let w = 0; w < Math.min(limit, items.length); w++) {
    workers.push(
      (async () => {
        while (next < items.length) {
          const i = next++;
          out[i] = await fn(items[i], i);
        }
      })(),
    );
  }
  await Promise.all(workers);
  return out;
}

function genreIdOf(request) {
  const list = Array.isArray(request && request.includedTags) ? request.includedTags : [];
  for (const t of list) {
    const id = oneLine(t && typeof t === 'object' ? t.id || t.label : t);
    if (/^\d+$/.test(id)) return id;
  }
  return '';
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.titles = new Map();
    this.genreList = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async get(url, accept) {
    const response = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { Accept: accept || 'text/html' } }));
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`TopManhua: HTTP ${response.status} for ${url.replace(SITE, '')}`);
    }
    return typeof response.data === 'string' ? response.data : String(response.data || '');
  }

  async getSearchTags() {
    if (!this.genreList) {
      const names = [];
      try {
        for (let page = 1; page <= 12; page++) {
          const data = JSON.parse(await this.get(`${SITE}/api/genres?page=${page}`, 'application/json'));
          const terms = Array.isArray(data && data.terms) ? data.terms : [];
          for (const t of terms) {
            if (t && /^\d+$/.test(String(t.id)) && Number(t.count) >= 20) names.push({ id: String(t.id), label: oneLine(t.name) });
          }
          if (!(data && data.hasMore)) break;
        }
      } catch (e) {
        console.error('TopManhua genre list failed: ' + (e && e.message));
      }
      this.genreList = names.sort((a, b) => a.label.localeCompare(b.label));
    }
    return this.genreList;
  }

  async titleInfo(slug) {
    if (this.titles.has(slug)) return this.titles.get(slug);
    const html = await this.get(`${SITE}/manhua/${slug}/`);
    const info = parseTitle(cheerio.load(html), slug);
    this.titles.set(slug, info);
    return info;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const page = (metadata && Number(metadata.page)) || 1;
    let url;
    if (query) {
      url = `${SITE}/search/${encodeURIComponent(query)}/` + (page > 1 ? `?page=${page}` : '');
    } else {
      const feed = FEEDS.find((f) => f.id === (request && request.feed)) || FEEDS[0];
      const params = [`sort=${feed.sort}`];
      const genre = genreIdOf(request);
      if (genre) params.push(`genre=${genre}`);
      url = (page > 1 ? `${SITE}/series/page/${page}/` : `${SITE}/series/`) + '?' + params.join('&');
    }
    const $ = cheerio.load(await this.get(url));
    const cards = parseCards($).filter((c) => c.type.toLowerCase() !== 'novel');
    const results = await mapLimit(cards, 4, async (c) => {
      let info = null;
      try {
        info = await this.titleInfo(c.slug);
      } catch (e) {
        info = null;
      }
      const result = {
        mangaId: c.slug,
        title: c.title,
        image: sized(absolute(c.cover), 320),
        medium: 'comics',
        ageRating: info ? info.age : 16,
      };
      if (info && info.genres.length) result.tags = info.genres;
      return result;
    });
    const next = cards.length && hasNextPage($) ? { page: page + 1 } : undefined;
    return { results, metadata: next };
  }

  async getMangaDetails(mangaId) {
    const slug = String(mangaId);
    const info = await this.titleInfo(slug);
    if (!info.title) throw new Error('TopManhua: title not found');
    const mangaInfo = {
      title: info.title,
      medium: 'comics',
      webURL: `${SITE}/manhua/${slug}/`,
      status: info.status,
      tags: info.genres,
      ageRating: info.age,
    };
    if (info.cover) mangaInfo.image = sized(absolute(info.cover), 640);
    if (info.desc) mangaInfo.desc = info.desc;
    if (info.author) mangaInfo.author = info.author;
    return { mangaInfo };
  }

  async getChapters(mangaId) {
    const slug = String(mangaId);
    const first = await this.get(`${SITE}/manhua/${slug}/?tab=chapters&chapter_page=1`);
    const $first = cheerio.load(first);
    const total = /Chapters \((\d+)\)/.exec(first);
    const pages = total ? Math.ceil(Number(total[1]) / CHAPTERS_PER_PAGE) : 20;
    const all = parseChapters($first);
    for (let page = 2; page <= pages; page++) {
      const rows = parseChapters(cheerio.load(await this.get(`${SITE}/manhua/${slug}/?tab=chapters&chapter_page=${page}`)));
      if (!rows.length) break;
      all.push(...rows);
    }
    const byNumber = new Map();
    for (const row of all) {
      const kept = byNumber.get(row.number);
      if (!kept || (row.uid && row.uid < kept.uid)) byNumber.set(row.number, row);
    }
    const chapters = Array.from(byNumber.values()).map((row) => {
      const out = { id: row.id, chapterId: row.id, name: row.name, number: row.number };
      if (row.time !== undefined) out.time = row.time;
      return out;
    });
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = String(mangaId);
    const chapter = String(chapterId);
    const $ = cheerio.load(await this.get(`${SITE}/manhua/${slug}/${chapter}/`));
    const pages = [];
    $('figure.reader-image img').each((_, img) => {
      const src = oneLine($(img).attr('src'));
      if (/^https:\/\//.test(src) && pages.indexOf(src) < 0) pages.push(src);
    });
    if (!pages.length) throw new Error('TopManhua has no pages for this chapter');
    return { id: chapter, mangaId: slug, pages, referer: SITE };
  }
}

module.exports = { Source };
