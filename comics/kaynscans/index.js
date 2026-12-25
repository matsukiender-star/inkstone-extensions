const SITE = 'https://kaynscans.com';
const NAME = 'Kayn Scans';
const COVER_HOSTS = ['kaynscans.com'];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const PAGE_SIZE = 30;

const FEEDS = [
  { id: 'popular', name: 'Most Popular', sort: 'popular' },
  { id: 'latest', name: 'Latest Updates', sort: 'latest' },
  { id: 'trending', name: 'Trending', sort: 'trending' },
  { id: 'newest', name: 'Newest Series', sort: 'newest' },
  { id: 'rating', name: 'Top Rated', sort: 'rating' },
  { id: 'bookmarked', name: 'Most Bookmarked', sort: 'bookmarked' },
  { id: 'longest', name: 'Most Chapters', sort: 'longest' },
  { id: 'alphabetical', name: 'A to Z', sort: 'alphabetical' },
];

const GENRES = [
  ['Academy', 'academy'],
  ['Action', 'action'],
  ['ActionApocalypse', 'actionapocalypse'],
  ['Actionfantasy', 'actionfantasy'],
  ['Adult', 'adult'],
  ['Adventure', 'adventure'],
  ['Authentic', 'authentic'],
  ['Based On A Novel', 'based-on-a-novel'],
  ['Battle Action', 'battle-action'],
  ['Capablewoman', 'capablewoman'],
  ['Comedy', 'comedy'],
  ['Coming Of Age Story', 'coming-of-age-story'],
  ['Comingofage', 'comingofage'],
  ['Darkfantasy', 'darkfantasy'],
  ['Drama', 'drama'],
  ['Ecchi', 'ecchi'],
  ['Fantasy', 'fantasy'],
  ['Fantasymartialarts', 'fantasymartialarts'],
  ['Friday Webtoons', 'friday-webtoons'],
  ['Full Color', 'full-color'],
  ['Gamefantasy', 'gamefantasy'],
  ['Gender Bender', 'gender-bender'],
  ['Genius Mc', 'genius-mc'],
  ['Growth', 'growth'],
  ['Harem', 'harem'],
  ['Hentai', 'hentai'],
  ['Historical', 'historical'],
  ['Historical Drama', 'historical-drama'],
  ['Horror', 'horror'],
  ['Josei', 'josei'],
  ['Lovecomedy', 'lovecomedy'],
  ['Magic', 'magic'],
  ['Martial Arts', 'martial-arts'],
  ['Martial Arts/Historical Drama', 'martial-arts-historical-drama'],
  ['Martialarts/Historicaldrama', 'martialarts-historicaldrama'],
  ['Mature', 'mature'],
  ['Modernfantasy', 'modernfantasy'],
  ['Munchkin', 'munchkin'],
  ['Mystery', 'mystery'],
  ['Noir', 'noir'],
  ['Past', 'past'],
  ['Possession', 'possession'],
  ['Psychological', 'psychological'],
  ['Regression', 'regression'],
  ['Reincarnation', 'reincarnation'],
  ['Return', 'return'],
  ['Revenge', 'revenge'],
  ['Romance', 'romance'],
  ['School Life', 'school-life'],
  ['Sci-Fi', 'sci-fi'],
  ['Seinen', 'seinen'],
  ['Serious', 'serious'],
  ['Shoujo', 'shoujo'],
  ['Shounen', 'shounen'],
  ['Slice Of Life', 'slice-of-life'],
  ['Sports', 'sports'],
  ['Supernatural', 'supernatural'],
  ['Tragedy', 'tragedy'],
  ['Wizard', 'wizard'],
  ['Worldview', 'worldview'],
];

const ADULT_LABELS = ['adult', 'hentai', 'smut', 'r 18', 'r18', 'erotica', 'cunnilingus', 'fellatio'];
const SEXUAL_LABELS = ['nudity', 'rape', 'reverse rape', 'sexual abuse', 'incest', 'prostitutes', 'tentacles', 'first time intercourse'];
const MATURE_LABELS = ['ecchi', 'mature', 'r 15', 'gore', 'seduction', 'perverted protagonist'];

const STATUS = { ONGOING: 'ONGOING', COMPLETED: 'COMPLETED', HIATUS: 'HIATUS', DROPPED: 'CANCELLED', DISCONTINUED: 'CANCELLED' };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
}

function label(text) {
  return oneLine(text).toLowerCase().replace(/[-_‐-―]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function plain(html) {
  const s = String(html === undefined || html === null ? '' : html).replace(/\r/g, '');
  if (!/[<&]/.test(s)) return s.trim();
  const $ = cheerio.load('<div>' + s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n') + '</div>');
  return $('div').first().text().replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function absolute(url) {
  const s = oneLine(url);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return `https:${s}`;
  return s.charAt(0) === '/' ? SITE + s : `${SITE}/${s}`;
}

function cover(src, width) {
  const full = absolute(src);
  if (!full) return '';
  let host = '';
  const m = /^https?:\/\/([^/]+)(\/.*)?$/i.exec(full);
  if (m) host = m[1].toLowerCase();
  if (COVER_HOSTS.indexOf(host) < 0) return full;
  const target = full.indexOf(SITE) === 0 ? full.slice(SITE.length) : full;
  return `${SITE}/_next/image?url=${encodeURIComponent(target)}&w=${width}&q=75`;
}

function timeOf(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(String(text || ''));
  if (!m) return undefined;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

function unlockIn(ms) {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(minutes / 60);
  const mm = minutes % 60;
  if (h > 0 && mm > 0) return `${h}h ${mm}m`;
  if (h > 0) return `${h}h`;
  if (mm > 0) return `${mm}m`;
  return 'moments';
}

function labelsOf(item) {
  const out = [];
  const take = (list) => {
    if (Array.isArray(list)) list.forEach((x) => out.push(label(x)));
  };
  take(item.genres);
  take(item.tags && item.tags.length ? item.tags : item.tag_slugs);
  return out.filter(Boolean);
}

function ageOf(item) {
  const labels = labelsOf(item);
  const has = (list) => labels.some((l) => list.indexOf(l) >= 0);
  const flagged = item.is_nsfw === true;
  if (has(ADULT_LABELS)) return 18;
  if (flagged && has(SEXUAL_LABELS)) return 18;
  if (flagged || has(SEXUAL_LABELS) || has(MATURE_LABELS)) return 16;
  return 0;
}

function authorOf(item) {
  const names = [];
  [item.author, item.artist].forEach((n) => {
    const t = oneLine(n);
    if (t && names.indexOf(t) < 0) names.push(t);
  });
  return names.join(', ');
}

function flightText(html) {
  const marker = 'self.__next_f.push([1,"';
  const text = String(html || '');
  let out = '';
  let from = 0;
  for (;;) {
    const at = text.indexOf(marker, from);
    if (at < 0) break;
    const start = at + marker.length - 1;
    let end = start + 1;
    for (;;) {
      end = text.indexOf('"', end);
      if (end < 0) break;
      let slashes = 0;
      for (let k = end - 1; text.charAt(k) === '\\'; k--) slashes++;
      if (slashes % 2 === 0) break;
      end += 1;
    }
    if (end < 0) break;
    try {
      out += JSON.parse(text.slice(start, end + 1));
    } catch (e) {
    }
    from = end + 1;
  }
  return out;
}

function balancedEnd(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let k = start; k < text.length; k++) {
    const c = text.charAt(k);
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return k + 1;
    }
  }
  return -1;
}

function chapterPages(html) {
  const text = flightText(html);
  const at = text.indexOf('"pages":[{"id":');
  if (at < 0) return null;
  const start = text.indexOf('[', at);
  const end = balancedEnd(text, start);
  if (end < 0) return null;
  try {
    const list = JSON.parse(text.slice(start, end));
    return Array.isArray(list) ? list : null;
  } catch (e) {
    return null;
  }
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.canon = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map((g) => ({ id: g[1], label: g[0] }));
  }

  async fetchText(url, accept) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await this.requests.schedule(App.createRequest({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: accept } }));
        if (response.status !== 429 && (response.status < 502 || response.status > 504)) return response;
        last = response;
      } catch (e) {
        if (attempt === 2) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
    return last;
  }

  async api(path) {
    const response = await this.fetchText(`${SITE}/api/ai${path}`, 'application/json');
    if (!response || response.status < 200 || response.status >= 300) {
      throw new Error(`${NAME}: HTTP ${response ? response.status : 0} for ${path.split('?')[0]}`);
    }
    try {
      return JSON.parse(String(response.data || ''));
    } catch (e) {
      throw new Error(`${NAME}: the answer for ${path.split('?')[0]} is not JSON`);
    }
  }

  tagNames(item) {
    const out = [];
    (item.genres || []).forEach((g) => out.push(oneLine(g)));
    const tags = Array.isArray(item.tags) && item.tags.length ? item.tags : (item.tag_slugs || []).map((s) => String(s).replace(/-/g, ' '));
    tags.forEach((t) => out.push(oneLine(t)));
    return out.filter(Boolean);
  }

  card(item) {
    const result = {
      mangaId: String(item.slug),
      title: oneLine(item.title),
      image: cover(item.cover_image, 256),
      medium: 'comics',
      ageRating: ageOf(item),
    };
    const tags = this.tagNames(item);
    if (tags.length) result.tags = tags;
    return result;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const first = included[0];
    const genre = oneLine(first && typeof first === 'object' ? first.id || first.label : first);
    const page = Math.max(1, (metadata && Number(metadata.page)) || 1);

    if (query) {
      if (query.length < 2 || page > 1) return { results: [], metadata: undefined };
      const data = await this.api(`/search?q=${encodeURIComponent(query)}&type=comic&limit=20&nsfw=include`);
      let items = Array.isArray(data && data.results) ? data.results : [];
      items = items.filter((it) => it.chapter_count !== 0);
      if (genre) items = items.filter((it) => (it.genre_slugs || []).indexOf(genre) >= 0);
      return { results: items.map((it) => this.card(it)).filter((r) => r.mangaId && r.title), metadata: undefined };
    }

    const params = ['type=comic', `limit=${PAGE_SIZE}`, `page=${page}`, `sort=${feed.sort}`, 'nsfw=include'];
    if (genre) params.push(`genre=${encodeURIComponent(genre)}`);
    const data = await this.api(`/series?${params.join('&')}`);
    const items = Array.isArray(data && data.data) ? data.data : [];
    const results = items.filter((it) => it.chapter_count !== 0).map((it) => this.card(it)).filter((r) => r.mangaId && r.title);
    const pager = data && data.pagination;
    const more = items.length > 0 && pager && pager.has_more === true;
    return { results, metadata: more ? { page: page + 1 } : undefined };
  }

  async getMangaDetails(mangaId) {
    const slug = oneLine(mangaId);
    if (!slug) throw new Error(`${NAME}: unknown title id`);
    const d = await this.api(`/series/${encodeURIComponent(slug)}?chapters=none&type=comic`);
    const title = oneLine(d && d.title);
    if (!title) throw new Error(`${NAME}: title not found`);
    const desc = plain(d.description);
    const info = {
      title,
      image: cover(d.cover_image, 640),
      status: STATUS[String(d.status || '').toUpperCase()] || 'UNKNOWN',
      tags: this.tagNames(d),
      webURL: absolute(d.url) || `${SITE}/series/comic/${slug}`,
      medium: 'comics',
      ageRating: ageOf(d),
    };
    info.desc = desc || 'No synopsis on the site yet.';
    const author = authorOf(d);
    if (author) info.author = author;
    const alts = (d.alternative_titles || []).map(oneLine).filter(Boolean);
    if (alts.length) info.altTitles = alts;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const slug = oneLine(mangaId);
    if (!slug) throw new Error(`${NAME}: unknown title id`);
    const rows = [];
    let total = 0;
    for (let page = 1; page <= 80; page++) {
      const data = await this.api(`/series/${encodeURIComponent(slug)}/chapters?limit=100&page=${page}&order=desc`);
      const list = Array.isArray(data && data.chapters) ? data.chapters : [];
      list.forEach((c) => rows.push(c));
      const pager = data && data.pagination;
      total = pager && Number(pager.total) ? Number(pager.total) : total;
      if (!list.length || !pager || pager.has_more !== true) break;
    }
    const now = Date.now();
    const seen = new Set();
    const chapters = [];
    rows.forEach((c) => {
      const number = Number(c.number);
      if (!isFinite(number)) return;
      const id = String(number);
      if (seen.has(id)) return;
      seen.add(id);
      let name = oneLine(c.title) || `Chapter ${id}`;
      if (c.is_free === false) {
        const until = timeOf(c.early_access_until);
        name += until !== undefined && until > now ? ` (Locked, unlocks in ${unlockIn(until - now)})` : ' (Locked)';
      }
      const chapter = { id, name, number };
      const time = timeOf(c.published_at);
      if (time !== undefined) chapter.time = time;
      chapters.push(chapter);
    });
    chapters.sort((a, b) => b.number - a.number);
    return chapters;
  }

  async publicName(slug) {
    const hit = this.canon.get(slug);
    if (hit && Date.now() - hit.at < 600000) return hit.name;
    let name = slug;
    try {
      const d = await this.api(`/series/${encodeURIComponent(slug)}?chapters=none&type=comic`);
      const m = /\/series\/comic\/([^/?#]+)/.exec(String((d && d.url) || ''));
      if (m) name = decodeURIComponent(m[1]);
    } catch (e) {
    }
    this.canon.set(slug, { at: Date.now(), name });
    return name;
  }

  async getChapterDetails(mangaId, chapterId) {
    const slug = oneLine(mangaId);
    const id = oneLine(chapterId);
    if (!slug || !/^\d+(\.\d+)?$/.test(id)) throw new Error(`${NAME}: unknown chapter`);
    const names = [await this.publicName(slug)];
    if (names[0] !== slug) names.push(slug);
    let list = null;
    for (let i = 0; i < names.length && !list; i++) {
      const response = await this.fetchText(`${SITE}/series/comic/${encodeURIComponent(names[i])}/chapter/${id}`, 'text/html');
      if (!response || response.status < 200 || response.status >= 300) {
        if (i === names.length - 1) throw new Error(`${NAME}: HTTP ${response ? response.status : 0} for chapter ${id}`);
        continue;
      }
      list = chapterPages(String(response.data || ''));
      if (list && !list.length) list = null;
    }
    if (!list) throw new Error(`${NAME} has no pages for this chapter`);
    if (list.some((p) => p && p.isRedacted === true)) {
      throw new Error(`${NAME}: this chapter is locked, it cannot be read without unlocking it on the site`);
    }
    if (list.some((p) => p && (p.isEncrypted === true || p.hasStrips === true || p.hasFragments === true || (Array.isArray(p.tiles) && p.tiles.length > 0)))) {
      throw new Error(`${NAME}: the site scrambles the pictures of this chapter, they cannot be shown yet`);
    }
    let pages = list.filter((p) => p && p.kind === 'CONTENT');
    if (!pages.length) pages = list.filter(Boolean);
    pages = pages
      .slice()
      .sort((a, b) => Number(a.pageNumber) - Number(b.pageNumber))
      .map((p) => absolute(p.imageUrl))
      .filter(Boolean);
    if (!pages.length) throw new Error(`${NAME} has no pages for this chapter`);
    return { id, mangaId: slug, pages };
  }
}

module.exports = { Source };
