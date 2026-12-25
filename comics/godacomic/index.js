const SITE = 'https://manhuascans.org';
const IMG_REFERER = 'https://manhuascans.org/';
const MAX_PAGE = 49;
const INDEX_TTL = 3 * 3600 * 1000;
const INDEX_KEEP = 7 * 24 * 3600 * 1000;
const TAG_PAGE_CAP = 200;
const BG_GAP = 800;
const BG_IDLE = 1200;
const BG_WINDOW_MAX = 13;

const FEEDS = [
  { id: 'popular', name: 'Popular', path: '/hots' },
  { id: 'recent', name: 'New', path: '/newss' },
  { id: 'trending', name: 'Trending', path: '/dayup' },
];

const GENRES = [
  ['manhwa', 'Manhwa'],
  ['manga', 'Manga'],
  ['manhua', 'Manhua'],
];

const TAGS = [
  ['action', 'Action'], ['adventure', 'Adventure'], ['comedy', 'Comedy'], ['drama', 'Drama'], ['fantasy', 'Fantasy'], ['romance', 'Romance'], ['isekai', 'Isekai'],
  ['magic', 'Magic'], ['supernatural', 'Supernatural'], ['reincarnation', 'Reincarnation'], ['harem', 'Harem'], ['ecchi', 'Ecchi'], ['mature', 'Mature'],
  ['martialarts', 'Martial Arts'], ['martial-arts', 'Martial Arts'], ['murim', 'Murim'], ['wuxia', 'Wuxia'], ['system', 'System'], ['returner', 'Returner'],
  ['schoollife', 'School Life'], ['sliceoflife', 'Slice of Life'], ['shounen', 'Shounen'], ['shoujo', 'Shoujo'], ['yaoi', 'Yaoi'], ['yuri', 'Yuri'],
  ['mystery', 'Mystery'], ['psychological', 'Psychological'], ['thriller', 'Thriller'], ['horror', 'Horror'], ['tragedy', 'Tragedy'], ['sci-fi', 'Sci-Fi'],
  ['historical', 'Historical'], ['military', 'Military'], ['sports', 'Sports'], ['villainess', 'Villainess'], ['demons', 'Demons'], ['monsters', 'Monsters'],
  ['monstergirls', 'Monster Girls'], ['genderswap', 'Gender Swap'], ['crossdressing', 'Crossdressing'], ['delinquents', 'Delinquents'], ['gyaru', 'Gyaru'],
  ['samurai', 'Samurai'], ['cooking', 'Cooking'], ['medical', 'Medical'], ['police', 'Police'], ['superhero', 'Superhero'], ['survival', 'Survival'],
  ['philosophical', 'Philosophical'], ['videogames', 'Video Games'], ['virtualreality', 'Virtual Reality'], ['timetravel', 'Time Travel'], ['genius-mc', 'Genius MC'],
  ['adaptation', 'Adaptation'], ['longstrip', 'Long Strip'], ['webcomic', 'Web Comic'], ['fullcolor', 'Full Color'], ['gore', 'Gore'], ['doujinshi', 'Doujinshi'],
  ['sexualviolence', 'Sexual Violence'], ['incest', 'Incest'], ['loli', 'Loli'], ['shota', 'Shota'],
];
const HIDDEN_TAGS = ['recommed', 'hots'];
const FILTER_TAGS = TAGS.filter((t) => ['martial-arts', 'loli', 'shota'].indexOf(t[0]) < 0);

const RATE_18 = ['sexualviolence', 'sexual-violence', 'incest', 'hentai', 'smut', 'adult', 'erotica', 'pornographic', 'lolicon', 'shotacon', 'rape', 'bdsm'];
const RATE_16 = ['ecchi', 'mature', 'doujinshi', 'sexual-content', 'nudity'];
const INDEX_18 = ['sexualviolence', 'incest'];
const INDEX_16 = ['mature', 'doujinshi', 'ecchi'];

const CHILD_WORD = /\blolis?\b|\blolita\b|\bshotas?\b|ロリ|ショタ|萝莉|蘿莉|正太|로리|쇼타|лоли|шота|لولي|شوتا/;

function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function repairText(text) {
  const value = String(text === undefined || text === null ? '' : text);
  if (!/[Â-ô][\u0080-¿]/.test(value)) return value;
  try {
    return decodeURIComponent(escape(value));
  } catch (e) {
    return value;
  }
}

function oneLine(text) {
  return repairText(text).replace(/\s+/g, ' ').trim();
}

function tagLabel(slug, text) {
  const hit = TAGS.find((t) => t[0] === slug);
  if (hit) return hit[1];
  return oneLine(String(text || '').replace(/^#/, '')) || slug;
}

function ageOfTags(slugs) {
  if (slugs.some((s) => RATE_18.indexOf(s) >= 0)) return 18;
  if (slugs.some((s) => RATE_16.indexOf(s) >= 0)) return 16;
  return 0;
}

function chapterNumber(name) {
  const m = /^\s*(?:chapter|chap\.?|ch\.?|episode|ep\.?)?\s*#?\s*(\d+(?:\.\d+)?)/i.exec(String(name || ''));
  return m ? Number(m[1]) : NaN;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.titles = new Map();
    this.coolUntil = 0;
    this.foreAt = 0;
    this.sent = [];
    this.state = App.createSourceStateManager();
    this.adult = null;
    this.adultDone = false;
    this.adultAt = 0;
    this.mature = null;
    this.matureDone = false;
    this.matureAt = 0;
    this.restored = null;
    this.crawling = null;
    this.crawlFailAt = 0;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map(([slug, label]) => ({ id: `g:${slug}`, label })).concat(FILTER_TAGS.map(([slug, label]) => ({ id: `t:${slug}`, label })));
  }

  async page(path, headers, background) {
    if (!background) this.foreAt = Date.now();
    let last = null;
    const tries = background ? 1 : 3;
    for (let attempt = 0; attempt < tries; attempt++) {
      const cool = this.coolUntil - Date.now();
      if (cool > 0) await pause(Math.min(cool, 12000));
      let response;
      const now = Date.now();
      this.sent = this.sent.filter((t) => now - t < 10000);
      this.sent.push(now);
      try {
        response = await this.requests.schedule(App.createRequest({ url: `${SITE}${path}`, method: 'GET', headers: headers || {} }));
      } catch (e) {
        if (attempt === tries - 1 || (e && (e.kind === 'challenge' || e.kind === 'blocked'))) throw e;
        await pause(700);
        continue;
      }
      if (response.status === 429 || (response.status >= 502 && response.status <= 504)) {
        last = response;
        if (response.status === 429) this.coolUntil = Date.now() + (background ? 15000 : 8000 * (attempt + 1));
        else if (!background) await pause(1500 * (attempt + 1));
        continue;
      }
      return response;
    }
    throw new Error(`GodaComic: HTTP ${last ? last.status : 0}`);
  }

  parseCards($) {
    const cards = [];
    const seen = new Set();
    $('.cardlist')
      .first()
      .find('a[href*="/manga/"]')
      .each((i, a) => {
        const href = String($(a).attr('href') || '');
        const m = /\/manga\/([^/?#]+)\/?$/.exec(href);
        if (!m || seen.has(m[1])) return;
        seen.add(m[1]);
        const img = $(a).find('img').first();
        const title = oneLine($(a).find('.cardtitle').first().text());
        if (!title) return;
        cards.push({ slug: m[1], title, image: String(img.attr('src') || '') });
      });
    return cards;
  }

  lastPage($, base) {
    let max = 1;
    $('a[href]').each((i, a) => {
      const m = /\/page\/(\d+)\/?$/.exec(String($(a).attr('href') || ''));
      if (m && String($(a).attr('href')).indexOf(base) >= 0) max = Math.max(max, Number(m[1]));
    });
    return max;
  }

  async listing(path, page, background) {
    const url = page > 1 ? `${path}/page/${page}` : path;
    const response = await this.page(url, undefined, background);
    if (response.status === 404) return { cards: [], last: page };
    if (response.status < 200 || response.status >= 300) throw new Error(`GodaComic: HTTP ${response.status} for ${url}`);
    const $ = cheerio.load(response.data);
    return { cards: this.parseCards($), last: this.lastPage($, path) };
  }

  async tagPage(tag, page) {
    try {
      return await this.listing(`/manga-tag/${tag}`, page, true);
    } catch (e) {
      return null;
    }
  }

  async quiet() {
    for (;;) {
      const now = Date.now();
      const recent = this.sent.filter((t) => now - t < 10000).length;
      if (now - this.foreAt >= BG_IDLE && now >= this.coolUntil && recent < BG_WINDOW_MAX) return;
      await pause(300);
    }
  }

  async stored(key) {
    try {
      const raw = await this.state.retrieve(key);
      const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (v && Array.isArray(v.slugs) && Date.now() - Number(v.at) < INDEX_KEEP) return v;
    } catch (e) {
      return null;
    }
    return null;
  }

  async keep(key, set) {
    try {
      await this.state.store(key, JSON.stringify({ at: Date.now(), slugs: Array.from(set) }));
    } catch (e) {
      console.error('GodaComic could not save the rating index: ' + (e && e.message));
    }
  }

  async restore() {
    const [a, m] = await Promise.all([this.stored('index18'), this.stored('index16')]);
    if (a) {
      this.adult = new Set(a.slugs);
      this.adultDone = true;
      this.adultAt = Number(a.at);
    }
    if (m) {
      this.mature = new Set(m.slugs);
      this.matureDone = true;
      this.matureAt = Number(m.at);
    }
  }

  async readTags(tags, into) {
    let holes = 0;
    for (const tag of tags) {
      let page = 1;
      let last = 1;
      while (page <= last && page <= TAG_PAGE_CAP) {
        await this.quiet();
        const got = await this.tagPage(tag, page);
        if (got) {
          got.cards.forEach((c) => into.add(c.slug));
          if (page === 1) last = got.last;
        } else if (this.coolUntil > Date.now()) {
          continue;
        } else {
          holes++;
          if (page === 1) return -1;
        }
        page++;
        await pause(BG_GAP);
      }
    }
    return holes;
  }

  async crawl() {
    const fresh = (at) => at && Date.now() - at < INDEX_TTL;
    if (!(this.adultDone && fresh(this.adultAt))) {
      const into = new Set();
      if (!this.adultDone) this.adult = into;
      const holes = await this.readTags(INDEX_18, into);
      if (holes < 0) {
        this.crawlFailAt = Date.now();
        return;
      }
      this.adult = into;
      this.adultDone = true;
      this.adultAt = Date.now();
      await this.keep('index18', into);
    }
    if (!(this.matureDone && fresh(this.matureAt))) {
      const into = new Set();
      if (!this.matureDone) this.mature = into;
      const holes = await this.readTags(INDEX_16, into);
      if (holes < 0) {
        this.crawlFailAt = Date.now();
        return;
      }
      this.mature = into;
      this.matureDone = true;
      this.matureAt = Date.now();
      await this.keep('index16', into);
    }
  }

  async ratings() {
    this.foreAt = Date.now();
    if (!this.restored) this.restored = this.restore().catch(() => {});
    await this.restored;
    const fresh = (at) => at && Date.now() - at < INDEX_TTL;
    if (!this.crawling && !(this.adultDone && this.matureDone && fresh(this.adultAt) && fresh(this.matureAt)) && Date.now() - this.crawlFailAt > 60000) {
      this.crawling = this.crawl()
        .catch((e) => {
          this.crawlFailAt = Date.now();
          console.error('GodaComic rating index failed: ' + (e && e.message));
        })
        .then(() => {
          this.crawling = null;
        });
    }
    return { adult: this.adult, mature: this.mature, adultDone: this.adultDone, whole: this.adultDone && this.matureDone };
  }

  rate(card, rated, forced) {
    const out = { mangaId: card.slug, title: card.title, image: card.image, referer: IMG_REFERER, medium: 'comics', webURL: `${SITE}/manga/${card.slug}` };
    let age;
    if (rated.adult && rated.adult.has(card.slug)) age = 18;
    else if (rated.mature && rated.mature.has(card.slug)) age = 16;
    if (forced !== undefined && (age === undefined || forced > age)) age = forced;
    if (!rated.adultDone && (age === undefined || age < 18) && CHILD_WORD.test(card.title.toLowerCase())) age = 18;
    if (age === undefined && rated.whole) age = 0;
    if (age !== undefined) out.ageRating = age;
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const page = (metadata && metadata.page) || 1;
    const rated = await this.ratings();
    if (query) {
      const response = await this.page(`/s/${encodeURIComponent(query)}`);
      if (response.status === 404) return { results: [] };
      if (response.status < 200 || response.status >= 300) throw new Error(`GodaComic: search answered HTTP ${response.status}`);
      const $ = cheerio.load(response.data);
      const total = Number(oneLine($('h2 .text-red-700').first().text())) || 0;
      if (!total) return { results: [] };
      if (page > 1) return { results: [] };
      const results = this.parseCards($).slice(0, total).map((c) => this.rate(c, rated));
      return { results };
    }
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const pick = included.length ? String((included[0] && included[0].id) || included[0] || '') : '';
    let path;
    let forced;
    if (pick.indexOf('g:') === 0 && GENRES.some((g) => g[0] === pick.slice(2))) {
      path = `/manga-genre/${pick.slice(2)}`;
    } else if (pick.indexOf('t:') === 0 && TAGS.some((t) => t[0] === pick.slice(2))) {
      path = `/manga-tag/${pick.slice(2)}`;
      const age = ageOfTags([pick.slice(2)]);
      if (age > 0) forced = age;
    } else {
      const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
      path = feed.path;
    }
    if (page > MAX_PAGE) return { results: [] };
    const found = await this.listing(path, page);
    const results = found.cards.map((c) => this.rate(c, rated, forced));
    return { results, metadata: results.length && page < found.last && page < MAX_PAGE ? { page: page + 1 } : undefined };
  }

  title(slug) {
    const hit = this.titles.get(slug);
    if (hit && Date.now() - hit.at < 180000) return hit.promise;
    const promise = this.page(`/manga/${encodeURIComponent(decodeURIComponent(slug))}`).then((response) => {
      if (response.status === 404) throw new Error('GodaComic: title not found');
      if (response.status < 200 || response.status >= 300) throw new Error(`GodaComic: HTTP ${response.status}`);
      const $ = cheerio.load(response.data);
      const mid = String($('#mangachapters').attr('data-mid') || '').trim();
      const h1 = $('h1').first();
      const name = oneLine(h1.contents().filter((i, n) => n.type === 'text').text());
      if (!name || !/^\d+$/.test(mid)) throw new Error('GodaComic: title page has no name or id');
      return { $, mid, name };
    });
    this.titles.set(slug, { at: Date.now(), promise });
    promise.catch(() => this.titles.delete(slug));
    return promise;
  }

  async getMangaDetails(mangaId) {
    const { $, name } = await this.title(mangaId);
    const rated = await this.ratings();
    const info = { title: name, medium: 'comics', referer: IMG_REFERER, webURL: `${SITE}/manga/${mangaId}` };
    const cover = String($('#MangaHistoryStorage').attr('data-cover') || '').trim();
    info.image = /^https?:\/\//.test(cover) ? cover : '';
    const statusText = oneLine($('h1').first().find('span').first().text()).toLowerCase();
    info.status = statusText.indexOf('ongoing') >= 0 ? 'ONGOING' : statusText.indexOf('complete') >= 0 ? 'COMPLETED' : statusText.indexOf('hiatus') >= 0 ? 'HIATUS' : statusText.indexOf('cancel') >= 0 ? 'CANCELLED' : 'UNKNOWN';
    const authors = [];
    $('#info a[href^="/manga-author/"]').each((i, a) => {
      const t = oneLine($(a).text()).replace(/\s*,\s*$/, '');
      if (t && authors.indexOf(t) < 0) authors.push(t);
    });
    if (authors.length) info.author = authors.join(', ');
    const labels = [];
    $('#info a[href^="/manga-genre/"]').each((i, a) => {
      const slug = String($(a).attr('href')).split('/').pop();
      const hit = GENRES.find((g) => g[0] === slug);
      if (hit && labels.indexOf(hit[1]) < 0) labels.push(hit[1]);
    });
    const slugs = [];
    $('#info a[href^="/manga-tag/"]').each((i, a) => {
      const slug = String($(a).attr('href')).split('/').pop();
      if (!slug || HIDDEN_TAGS.indexOf(slug) >= 0) return;
      slugs.push(slug);
      const label = tagLabel(slug, $(a).text());
      if (labels.indexOf(label) < 0) labels.push(label);
    });
    info.tags = labels;
    let age = ageOfTags(slugs);
    if (!slugs.length) age = 18;
    if (rated.adult && rated.adult.has(mangaId)) age = 18;
    else if (age < 16 && rated.mature && rated.mature.has(mangaId)) age = 16;
    info.ageRating = age;
    let desc = '';
    try {
      const ld = JSON.parse($('script[type="application/ld+json"]').first().html() || '{}');
      desc = repairText(ld.description || '');
    } catch (e) {
      desc = '';
    }
    if (!desc) desc = repairText($('#info p.text-medium').first().text());
    desc = desc.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (desc) info.desc = desc;
    return { mangaInfo: info };
  }

  async getChapters(mangaId) {
    const { mid } = await this.title(mangaId);
    const response = await this.page(`/manga/get?mid=${mid}&mode=all`, { Referer: IMG_REFERER });
    if (response.status === 403) throw new Error('GodaComic refused the chapter list (HTTP 403, its firewall wants the site as Referer and a stack that speaks HTTP/2)');
    if (response.status < 200 || response.status >= 300) throw new Error(`GodaComic: chapter list answered HTTP ${response.status}`);
    const $ = cheerio.load(response.data);
    const rows = [];
    const seen = new Set();
    $('.chapteritem a[data-cs]').each((i, a) => {
      const cs = String($(a).attr('data-cs') || '').trim();
      if (!/^\d+$/.test(cs) || seen.has(cs)) return;
      seen.add(cs);
      const name = oneLine($(a).attr('data-ct')) || oneLine($(a).find('.chaptertitle').text()) || `Chapter ${rows.length + 1}`;
      const row = { id: `${mid}-${cs}`, chapterId: `${mid}-${cs}`, name };
      const number = chapterNumber(name);
      if (Number.isFinite(number)) row.number = number;
      rows.push(row);
    });
    if (!rows.length) throw new Error('GodaComic has no chapters for this title yet');
    return rows.reverse();
  }

  async getChapterDetails(mangaId, chapterId) {
    const m = /^(\d+)-(\d+)$/.exec(String(chapterId));
    if (!m) throw new Error('GodaComic: unknown chapter id');
    const response = await this.page(`/chapter/getcontent?m=${m[1]}&c=${m[2]}`);
    if (response.status === 404) throw new Error('GodaComic: this chapter no longer exists');
    if (response.status < 200 || response.status >= 300) throw new Error(`GodaComic: chapter answered HTTP ${response.status}`);
    const $ = cheerio.load(response.data);
    const pages = [];
    const take = (u) => {
      const url = String(u || '').trim();
      if (/^https?:\/\//.test(url) && url.indexOf('/offer/') < 0 && pages.indexOf(url) < 0) pages.push(url);
    };
    $('img[data-src]').each((i, el) => take($(el).attr('data-src')));
    if (!pages.length) $('#chapcontent img').each((i, el) => take($(el).attr('src')));
    if (!pages.length) throw new Error('GodaComic has no pages for this chapter yet');
    return { id: chapterId, mangaId, pages, referer: IMG_REFERER };
  }
}

module.exports = { Source };
