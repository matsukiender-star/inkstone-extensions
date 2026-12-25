const SITE = 'https://manhwato.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', path: '/' },
  { id: 'popular', name: 'Popular', path: '/top-manga' },
  { id: 'completed', name: 'Completed', path: '/completed-manhwa' },
  { id: 'az', name: 'A to Z', path: '/manhwa-list' },
];

const GENRES = [["action", "Action"], ["adaptation", "Adaptation"], ["adult", "Adult"], ["adventure", "Adventure"], ["boy-love", "Boy love"], ["comedy", "Comedy"], ["comic", "Comic"], ["cooking", "Cooking"], ["crime", "Crime"], ["doujinshi", "Doujinshi"], ["drama", "Drama"], ["ecchi", "Ecchi"], ["fantasy", "Fantasy"], ["full-color", "Full Color"], ["game", "Game"], ["gender-bender", "Gender Bender"], ["harem", "Harem"], ["historical", "Historical"], ["horror", "Horror"], ["isekai", "Isekai"], ["josei", "Josei"], ["magic", "Magic"], ["manga", "Manga"], ["manhua", "Manhua"], ["manhwa", "Manhwa"], ["martial-arts", "Martial Arts"], ["mature", "Mature"], ["mecha", "Mecha"], ["medical", "Medical"], ["mystery", "Mystery"], ["ntr", "NTR"], ["oneshot", "Oneshot"], ["psychological", "Psychological"], ["reincarnation", "Reincarnation"], ["romance", "Romance"], ["school-life", "School life"], ["sci-fi", "Sci-fi"], ["seinen", "Seinen"], ["shoujo", "Shoujo"], ["shoujo-ai", "Shoujo ai"], ["shounen", "Shounen"], ["shounen-ai", "Shounen ai"], ["slice-of-life", "Slice Of Life"], ["smut", "Smut"], ["soft-yaoi", "Soft Yaoi"], ["soft-yuri", "Soft Yuri"], ["sports", "Sports"], ["super-power", "Super Power"], ["supernatural", "Supernatural"], ["survival", "SURVIVAL"], ["time-travel", "Time travel"], ["tragedy", "Tragedy"], ["villainess", "Villainess"], ["webtoon", "Webtoon"], ["webtoons", "Webtoons"], ["yaoi", "Yaoi"]];

const EXPLICIT_GENRES = ['adult', 'hentai', 'smut', 'uncensored', 'yaoi', 'erotica', 'porn', 'pornographic', 'explicit', 'futanari'];
const MATURE_GENRES = ['mature', 'ecchi', 'ntr', 'doujinshi', 'soft-yaoi', 'boy-love'];
const STATUS = { ongoing: 'ONGOING', completed: 'COMPLETED', hiatus: 'HIATUS', dropped: 'CANCELLED' };

function oneLine(text) {
  return String(text === undefined || text === null ? '' : text).replace(/<[^>]+>/g, ' ').replace(/&#8217;|&rsquo;/g, "'").replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

function absolute(u) {
  const s = oneLine(u);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' ? SITE + s : `${SITE}/${s}`;
}

function dayMs(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

function cardsOf(body) {
  const out = [];
  const seen = new Set();
  const add = (slug, title, image, kind, adult) => {
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    out.push({ slug, title, image, rawCard: kind === 'raw' || /-raw$/.test(slug), adultCard: !!adult });
  };
  const re = /<article class="mt-(?:update|card)"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    const s = /href="\/manhwa\/([^"\/]+)"/.exec(m[1]);
    if (!s) continue;
    const t = /title="([^"]*)"/.exec(m[1]);
    const img = /<img[^>]+src="([^"]+)"/.exec(m[1]);
    const kinds = (m[1].match(/mt-kind--(\w+)/g) || []).map((k) => k.slice(10));
    add(s[1], oneLine(t ? t[1] : s[1]), img ? absolute(img[1]) : '', kinds.indexOf('raw') >= 0 ? 'raw' : '', /mt-adult/.test(m[1]));
  }
  const az = /<ul class="mt-azlist">([\s\S]*?)<\/ul>/.exec(body);
  if (az) {
    const row = /<li>\s*<a href="\/manhwa\/([^"\/]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let r;
    while ((r = row.exec(az[1])) !== null) add(r[1], oneLine(r[2]), '', '', false);
  }
  return out;
}

function parseTitle(slug, body) {
  const hs = body.indexOf('mt-dhero');
  const he = hs >= 0 ? body.indexOf('mt-dhero__teaser', hs) : -1;
  const hero = hs >= 0 && he > hs ? body.slice(hs, he) : '';
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body);
  const alt = /<p class="mt-dhero__alt">([\s\S]*?)<\/p>/.exec(body);
  const by = /<p class="mt-dhero__by">[\s\S]*?<a [^>]*>([\s\S]*?)<\/a>/.exec(body);
  const genreBlock = /<ul class="mt-dhero__genres"[^>]*>([\s\S]*?)<\/ul>/.exec(body);
  const genres = [];
  if (genreBlock) {
    const g = /href="\/manhwa-genre\/([^"]+)"/g;
    let x;
    while ((x = g.exec(genreBlock[1])) !== null) if (genres.indexOf(x[1]) < 0) genres.push(x[1]);
  }
  const kinds = [];
  const k = /mt-kind--(\w+)/g;
  let y;
  while ((y = k.exec(hero)) !== null) if (['manga', 'manhwa', 'manhua', 'raw'].indexOf(y[1]) >= 0 && kinds.indexOf(y[1]) < 0) kinds.push(y[1]);
  const st = /mt-kind--(ongoing|completed|hiatus|dropped)/.exec(hero);
  const cover = /<figure class="mt-dhero__cover"[^>]*>\s*<img[^>]+src="([^"]+)"/.exec(body);
  const about = /<div class="mt-synopsis"[^>]*>\s*<div class="about">([\s\S]*?)<\/div>/.exec(body);
  const chapters = [];
  const cl = /<ol class="mt-clist[^"]*"[^>]*>([\s\S]*?)<\/ol>/.exec(body);
  if (cl) {
    for (const part of cl[1].split('<li data-ch="').slice(1)) {
      const href = /href="\/manhwa\/[^"\/]+\/([^"]+)"/.exec(part);
      const name = /mt-clist__name">([\s\S]*?)<\/span>/.exec(part);
      const when = /<time datetime="([^"]+)"/.exec(part);
      if (!href) continue;
      const label = oneLine(name ? name[1] : '');
      const num = /Chapter\s+([\d.]+)/i.exec(label);
      chapters.push({ id: href[1], name: label || 'Chapter', number: num ? Number(num[1]) : 0, time: dayMs(when ? when[1] : '') });
    }
  }
  const explicitBadge = /mt-adult/.test(hero);
  return {
    slug,
    title: oneLine(h1 ? h1[1] : slug),
    alt: oneLine(alt ? alt[1] : ''),
    author: oneLine(by ? by[1] : ''),
    image: cover ? absolute(cover[1]) : '',
    desc: oneLine(about ? about[1] : ''),
    genres,
    kinds,
    raw: kinds.indexOf('raw') >= 0 || /-raw$/.test(slug),
    status: st ? STATUS[st[1]] || 'UNKNOWN' : 'UNKNOWN',
    adultBadge: explicitBadge,
    chapters,
  };
}

function ageOf(info, adultCard) {
  const g = info.genres || [];
  if (adultCard || info.adultBadge || g.some((x) => EXPLICIT_GENRES.indexOf(x) >= 0)) return 18;
  if (g.some((x) => MATURE_GENRES.indexOf(x) >= 0)) return 16;
  return 0;
}

function qs(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.titles = new Map();
    this.adultCards = new Map();
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    return GENRES.map((g) => ({ id: g[0], label: g[1] }));
  }

  async page(path) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await this.requests.schedule(App.createRequest({ url: SITE + path, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html' } }));
      if (response.status === 404) return null;
      if (response.status >= 200 && response.status < 300) return String(response.data || '');
      last = response.status;
      if (response.status !== 429 && response.status < 500) break;
    }
    throw new Error(`Manhwato: HTTP ${last}`);
  }

  titleInfo(slug) {
    if (!this.titles.has(slug)) {
      const promise = this.page(`/manhwa/${slug}`).then((body) => {
        if (body === null) throw new Error('Manhwato: title not found');
        return parseTitle(slug, body);
      });
      this.titles.set(slug, promise);
      promise.catch(() => this.titles.delete(slug));
    }
    return this.titles.get(slug);
  }

  async rateCards(cards) {
    const out = [];
    for (let i = 0; i < cards.length; i += 3) {
      const batch = cards.slice(i, i + 3);
      const infos = await Promise.all(batch.map((c) => this.titleInfo(c.slug).catch(() => null)));
      batch.forEach((c, j) => {
        const info = infos[j];
        if (!info) return;
        if (info.raw || c.rawCard) return;
        out.push({ card: c, info });
      });
    }
    return out;
  }

  async getSearchResults(request, metadata) {
    const query = oneLine(request && request.title);
    const included = Array.isArray(request && request.includedTags) ? request.includedTags : [];
    const genre = included.length ? oneLine(included[0] && typeof included[0] === 'object' ? included[0].id || included[0].label : included[0]) : '';
    const page = (metadata && Number(metadata.page)) || 1;
    const feed = FEEDS.find((f) => f.id === ((request && request.feed) || FEEDS[0].id)) || FEEDS[0];
    let path;
    if (query) path = `/search?${qs({ q: query })}`;
    else if (genre) path = `/manhwa-genre/${encodeURIComponent(genre)}`;
    else path = feed.path;
    if (page > 1) path += (path.indexOf('?') >= 0 ? '&' : '?') + `page=${page}`;
    const body = await this.page(path);
    if (body === null) return { results: [] };
    const cards = cardsOf(body);
    const rated = await this.rateCards(cards);
    const results = [];
    for (const { card, info } of rated) {
      if (query && genre && info.genres.indexOf(genre) < 0) continue;
      results.push({ mangaId: card.slug, title: info.title, image: info.image || card.image, medium: 'comics', ageRating: ageOf(info, card.adultCard) });
    }
    const more = cards.length > 0 && (body.indexOf(`page=${page + 1}"`) >= 0 || body.indexOf('Next page') >= 0);
    return { results, metadata: more ? { page: page + 1 } : undefined };
  }

  async getMangaDetails(mangaId) {
    const info = await this.titleInfo(mangaId);
    if (info.raw) throw new Error('Manhwato: this title is a raw (untranslated) upload, not English');
    const tags = info.genres.map((g) => { const hit = GENRES.find((x) => x[0] === g); return hit ? hit[1] : g; });
    const mangaInfo = {
      title: info.title,
      image: info.image,
      desc: info.desc || undefined,
      status: info.status,
      tags,
      author: info.author || undefined,
      webURL: `${SITE}/manhwa/${mangaId}`,
      medium: 'comics',
      ageRating: ageOf(info, this.adultCards.get(mangaId)),
    };
    if (info.alt) mangaInfo.altTitle = info.alt;
    return { mangaInfo };
  }

  async getChapters(mangaId) {
    const info = await this.titleInfo(mangaId);
    if (info.raw) throw new Error('Manhwato: this title is a raw (untranslated) upload, not English');
    const chapters = info.chapters.map((c) => {
      const row = { id: c.id, chapterId: c.id, name: c.name, number: c.number };
      if (c.time !== undefined) row.time = c.time;
      return row;
    });
    if (!chapters.length) throw new Error('Manhwato has no chapters for this title yet');
    return chapters;
  }

  async getChapterDetails(mangaId, chapterId) {
    const body = await this.page(`/manhwa/${mangaId}/${chapterId}`);
    if (body === null) throw new Error('Manhwato: chapter not found');
    const pages = [];
    const re = /<figure class="mt-page"[^>]*>\s*<img[^>]+src="([^"]+)"/g;
    let m;
    while ((m = re.exec(body)) !== null) pages.push(absolute(m[1]));
    if (!pages.length) throw new Error('Manhwato has no pages for this chapter yet');
    return { id: chapterId, mangaId, pages };
  }
}

module.exports = { Source };
