const SITE_BASE = 'https://lelscan.net';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function cleanText(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function coverUrlFor(mangaId) {
  return `${SITE_BASE}/mangas/${mangaId}/thumb_cover.jpg`;
}

function seriesUrlFor(mangaId) {
  return `${SITE_BASE}/${encodeURIComponent(mangaId)}/`;
}

function chapterUrlFor(mangaId, chapterId) {
  return `${SITE_BASE}/${encodeURIComponent(mangaId)}/chapitre-${encodeURIComponent(chapterId)}/`;
}

function absoluteImageUrl(src) {
  const trimmed = (src || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed.startsWith('/') ? `${SITE_BASE}${trimmed}` : `${SITE_BASE}/${trimmed}`;
}

function toPartialManga(entry) {
  return {
    mangaId: entry.mangaId,
    title: entry.title,
    image: coverUrlFor(entry.mangaId),
    webURL: seriesUrlFor(entry.mangaId),
    medium: 'comics',
  };
}

function slugToTitle(mangaId) {
  return (mangaId || '')
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function parseCatalog($) {
  const results = [];
  const seen = new Set();
  $('#cat-grid li.cat-item').each((_, el) => {
    const slug = ($(el).attr('data-slug') || '').trim();
    const title = cleanText($(el).find('.cat-name').first().text());
    if (!slug || !title || seen.has(slug)) return;
    seen.add(slug);
    results.push({ mangaId: slug, title });
  });
  return results;
}

class Source {
  getSourceFeeds() {
    return [
      { id: 'catalog', name: 'Catalog (A-Z)' },
      { id: 'latest', name: 'Latest Chapters' },
    ];
  }

  async getSearchResults(request, metadata) {
    if (request && request.medium === 'novel') return { results: [] };

    const query = ((request && request.title) || '').trim();
    const html = await this.requestHTML(SITE_BASE + '/');
    const $ = cheerio.load(html);
    const catalog = parseCatalog($);

    if (query) {
      const q = query.toLowerCase();
      return {
        results: catalog.filter((entry) => entry.title.toLowerCase().includes(q)).map(toPartialManga),
      };
    }

    const feed = (request && request.feed) || 'catalog';
    if (feed === 'latest') {
      const titles = new Map(catalog.map((e) => [e.mangaId, e.title]));
      const results = [];
      const seen = new Set();
      $('a[href]').each((_, a) => {
        const m = ($(a).attr('href') || '').match(/^\/([a-z0-9-]+)\/chapitre-[0-9.]+\/?$/i);
        if (!m || seen.has(m[1]) || !titles.has(m[1])) return;
        seen.add(m[1]);
        results.push(toPartialManga({ mangaId: m[1], title: titles.get(m[1]) }));
      });
      return { results };
    }

    return { results: catalog.map(toPartialManga) };
  }

  async getMangaDetails(mangaId) {
    const url = seriesUrlFor(mangaId);
    const $ = cheerio.load(await this.requestHTML(url));
    const title = cleanText($('h1.hero-title').first().text()) || slugToTitle(mangaId) || mangaId;
    return {
      mangaInfo: {
        title,
        image: coverUrlFor(mangaId),
        desc: '',
        status: 'UNKNOWN',
        tags: [],
        webURL: url,
        medium: 'comics',
      },
    };
  }

  async getChapters(mangaId) {
    const $ = cheerio.load(await this.requestHTML(seriesUrlFor(mangaId)));
    const prefix = `/${mangaId}/chapitre-`;
    const raw = [];
    const seen = new Set();
    $('a[href]').each((_, a) => {
      const href = ($(a).attr('href') || '').trim();
      if (!href.startsWith(prefix) || !$(a).find('.chap-num').length) return;
      const chapterId = href.slice(prefix.length).replace(/\/$/, '');
      if (!/^[0-9]+(?:\.[0-9]+)?$/.test(chapterId) || seen.has(chapterId)) return;
      seen.add(chapterId);
      const stamp = Date.parse(($(a).find('time').attr('datetime') || '') + 'T00:00:00Z');
      raw.push({
        id: chapterId,
        chapterId,
        name: cleanText($(a).find('.chap-num').text()) || `Chapitre ${chapterId}`,
        number: parseFloat(chapterId),
        time: Number.isFinite(stamp) ? stamp : undefined,
      });
    });
    return raw.reverse();
  }

  async getChapterDetails(mangaId, chapterId) {
    const html = await this.requestHTML(chapterUrlFor(mangaId, chapterId));
    const $ = cheerio.load(html);
    let data = null;
    $('script').each((_, el) => {
      if (data) return;
      const text = $(el).text();
      if (text.indexOf('"pages"') === -1) return;
      try {
        const parsed = JSON.parse(text);
        if (parsed && Array.isArray(parsed.pages)) data = parsed;
      } catch (e) {
      }
    });
    const pages = ((data && data.pages) || [])
      .slice()
      .sort((a, b) => (a.n || 0) - (b.n || 0))
      .map((p) => absoluteImageUrl(p.src))
      .filter(Boolean);
    if (!pages.length) throw new Error(`Lelscans: no pages found for ${mangaId} chapter ${chapterId}`);
    return { id: chapterId, mangaId, pages };
  }

  async requestHTML(url) {
    const manager = App.createRequestManager({});
    const request = App.createRequest({
      url,
      method: 'GET',
      headers: { 'User-Agent': UA },
    });
    const response = await manager.schedule(request);
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`);
    }
    return response.data;
  }
}

module.exports = { Source };
