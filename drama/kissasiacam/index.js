const SITE = 'https://kissasia.cam';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SERVER = 'KissAsia';
const PAGE_SIZE = 20;

const FEEDS = [
  { id: 'latest', name: 'Latest Updates', path: '/tvshows/' },
  { id: 'trending', name: 'Trending', path: '/trending/' },
  { id: 'movies', name: 'Movies', path: '/movies/' },
  { id: 'korean', name: 'Korean Drama', path: '/genre/korean-drama/' },
  { id: 'chinese', name: 'Chinese Drama', path: '/genre/chinese-drama/' },
  { id: 'thai', name: 'Thai Drama', path: '/genre/thai-drama/' },
  { id: 'japan', name: 'Japan Drama', path: '/genre/japan-drama/' },
  { id: 'taiwan', name: 'Taiwan Drama', path: '/genre/taiwan-drama/' },
  { id: 'philippines', name: 'Philippines', path: '/genre/philippines/' },
];

const EXPLICIT_GENRE_SLUGS = ['vivamax', 'channel-18', '18', 'tbonx'];
const HIDDEN_GENRES = ['vivamax', 'channel 18+', '18+', 'tbonx'];
const SUGGESTIVE_TITLE = /\b(sex|sexy|sexual|erotic|erotica|nympho|seduce|seducing|seduction|porn|xxx)\b/i;

const DEAD_STREAM_HOSTS = ['vidmmo.com'];
const DEAD_SUBTITLE_HOSTS = ['sub.wyzie.ru'];
const NEEDS_AGENT_HOSTS = ['zudrama.top', 'dramasub.top'];
const NOTICE_HOSTS = ['dramasub.top'];

const LANGUAGE_CODES = {
  english: 'en', khmer: 'km', arabic: 'ar', filipino: 'fil', tagalog: 'fil', french: 'fr', hindi: 'hi', malay: 'ms', indonesian: 'id', indonesia: 'id',
  german: 'de', spanish: 'es', portuguese: 'pt', vietnamese: 'vi', thai: 'th', korean: 'ko', chinese: 'zh', japanese: 'ja', turkish: 'tr',
  russian: 'ru', italian: 'it', burmese: 'my', bengali: 'bn', tamil: 'ta', telugu: 'te', urdu: 'ur', persian: 'fa', hebrew: 'he', dutch: 'nl',
  polish: 'pl', romanian: 'ro', greek: 'el', swedish: 'sv', czech: 'cs', hungarian: 'hu', nepali: 'ne', sinhala: 'si', mongolian: 'mn',
};

function cleanText(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function titleOf(text) {
  return cleanText(decodeEntities(text));
}

function ratingOf(title, adult) {
  if (adult) return 18;
  return SUGGESTIVE_TITLE.test(String(title || '')) ? 16 : 0;
}

function makeId(type, slug) {
  return `${type === 'movie' ? 'movie' : 'tv'}~${slug}`;
}

function parseId(mangaId) {
  const id = String(mangaId || '');
  let m = /^(tv|movie)~(.+)$/.exec(id);
  if (!m) m = /^(tv|movie)-\d+-(.+)$/.exec(id);
  if (!m) throw new Error('KissAsian does not know this title id: ' + id);
  return { type: m[1], slug: m[2] };
}

function pageUrlOf(ref) {
  return `${SITE}/${ref.type === 'movie' ? 'movies' : 'tvshows'}/${encodeURIComponent(ref.slug)}/`;
}

function slugOfLink(href) {
  const m = /\/(tvshows|movies)\/([^/?#]+)/.exec(String(href || ''));
  return m ? { type: m[1] === 'movies' ? 'movie' : 'tv', slug: m[2] } : null;
}

function languageOf(track) {
  const name = cleanText(track.label).toLowerCase();
  if (LANGUAGE_CODES[name]) return LANGUAGE_CODES[name];
  return /^[a-z]{2,3}(-[a-z]{2,4})?$/.test(name) ? name : name.replace(/[^a-z]/g, '').slice(0, 3);
}

function languageLabel(track) {
  const raw = cleanText(track.label);
  if (!raw) return 'Subtitles';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function hostOf(url) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(String(url || ''));
  return m ? m[1].toLowerCase() : '';
}

function hostIn(host, list) {
  return list.some((h) => host === h || host.endsWith('.' + h));
}

function checkVideo(raw) {
  const url = cleanText(raw)
    .replace(/^(https?:\/\/[^/]*\.rumble\.cloud)a(?=\/)/i, '$1')
    .replace(/\.mp44(?=$|[?#])/i, '.mp4');
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) return { error: 'KissAsian gave no usable video address for this episode' };
  const host = hostOf(url);
  if (!host || host.indexOf('..') !== -1) return { error: 'KissAsian gave a broken video address for this episode' };
  if (hostIn(host, DEAD_STREAM_HOSTS)) return { error: 'KissAsian plays this episode from ' + host + ', a host that no longer exists' };
  const path = url.split(/[?#]/)[0];
  if (/\.tar$/i.test(path)) return { error: 'KissAsian serves this episode as a chunk archive that no player opens' };
  return { url, host, isHls: /\.m3u8$/i.test(path) };
}

function playerData(html) {
  const marker = html.indexOf('var sbvpConfig');
  if (marker === -1) return null;
  const start = html.indexOf('{', marker);
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const config = JSON.parse(html.slice(start, i + 1));
        const sets = config && config.initialData ? Object.keys(config.initialData).map((k) => config.initialData[k]) : [];
        const first = sets.filter((s) => s && Array.isArray(s.videos))[0];
        return first || null;
      } catch (e) {
        return null;
      }
    }
  }
  return null;
}

function episodeKey(id) {
  const m = /^s(\d+)-ep-(\d+(?:\.\d+)?)$/i.exec(String(id || ''));
  return m ? { season: Number(m[1]), number: Number(m[2]) } : null;
}

class Source {
  constructor() {
    this.requests = App.createRequestManager({});
    this.genres = null;
    this.notices = new Map();
    this.titles = new Map();
    this.adult = null;
  }

  getSourceFeeds() {
    return FEEDS.map((f) => ({ id: f.id, name: f.name }));
  }

  async getSearchTags() {
    if (this.genres) return this.genres;
    try {
      const $ = cheerio.load(await this.requestHTML(`${SITE}/`));
      const seen = new Set();
      const list = [];
      $('a[href*="/genre/"]').each((_, el) => {
        const m = /\/genre\/([^/?#]+)/.exec($(el).attr('href') || '');
        const label = titleOf($(el).text());
        if (!m || !label || seen.has(m[1]) || EXPLICIT_GENRE_SLUGS.indexOf(m[1]) !== -1) return;
        seen.add(m[1]);
        list.push({ id: m[1], label });
      });
      if (list.length) this.genres = list;
      return list;
    } catch (e) {
      console.error('KissAsian getSearchTags failed: ' + (e && e.message));
      return [];
    }
  }

  async adultSlugs() {
    if (this.adult && Date.now() - this.adult.at < 30 * 60 * 1000) return this.adult.slugs;
    const slugs = new Set();
    try {
      const genres = await this.requestJSON(`${SITE}/wp-json/wp/v2/genres?slug=${EXPLICIT_GENRE_SLUGS.join(',')}&per_page=20&_fields=id`);
      const ids = (Array.isArray(genres) ? genres : []).map((g) => g.id).join(',');
      if (ids) {
        for (const type of ['movies', 'tvshows']) {
          const first = await this.send({ url: `${SITE}/wp-json/wp/v2/${type}?genres=${ids}&per_page=100&page=1&_fields=slug`, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } });
          const pages = Math.min(Number(first.headers && (first.headers['x-wp-totalpages'] || first.headers['X-WP-TotalPages'])) || 1, 20);
          const read = (data) => {
            let rows = [];
            try {
              rows = JSON.parse(data);
            } catch (e) {
              rows = [];
            }
            (Array.isArray(rows) ? rows : []).forEach((r) => r && r.slug && slugs.add(type + '/' + r.slug));
          };
          read(first.data);
          const rest = [];
          for (let p = 2; p <= pages; p++) rest.push(this.requestJSON(`${SITE}/wp-json/wp/v2/${type}?genres=${ids}&per_page=100&page=${p}&_fields=slug`));
          (await Promise.all(rest.map((r) => r.catch(() => [])))).forEach((rows) => (Array.isArray(rows) ? rows : []).forEach((r) => r && r.slug && slugs.add(type + '/' + r.slug)));
        }
        this.adult = { at: Date.now(), slugs };
      }
    } catch (e) {
      if (e && (e.kind === 'challenge' || e.kind === 'blocked')) throw e;
    }
    return slugs;
  }

  isAdult(slugs, ref) {
    return slugs.has((ref.type === 'movie' ? 'movies/' : 'tvshows/') + ref.slug);
  }

  async getSearchResults(request, metadata) {
    const query = cleanText(request && request.title);
    const tags = ((request && request.includedTags) || []).filter((t) => t && t.id);
    const feedId = (request && request.feed) || FEEDS[0].id;
    const page = (metadata && metadata.page) || 1;

    let path;
    let search = '';
    let genreAdult = false;
    if (query) {
      path = page > 1 ? `/page/${page}/` : '/';
      search = `?s=${encodeURIComponent(query)}`;
    } else if (tags.length) {
      path = `/genre/${encodeURIComponent(tags[0].id)}/` + (page > 1 ? `page/${page}/` : '');
    } else {
      const feed = FEEDS.filter((f) => f.id === feedId)[0] || FEEDS[0];
      path = feed.path + (page > 1 ? `page/${page}/` : '');
    }
    genreAdult = !query && tags.length > 0 && EXPLICIT_GENRE_SLUGS.indexOf(String(tags[0].id)) !== -1;

    let html;
    try {
      html = await this.requestHTML(`${SITE}${path}${search}`);
    } catch (e) {
      if (page > 1 && !(e && (e.kind === 'challenge' || e.kind === 'blocked'))) return { results: [], metadata: undefined };
      throw e;
    }
    const $ = cheerio.load(html);
    const slugs = await this.adultSlugs();
    const results = [];
    const seen = new Set();
    const add = (ref, title, image, label) => {
      if (!ref || !title) return;
      const mangaId = makeId(ref.type, ref.slug);
      if (seen.has(mangaId)) return;
      seen.add(mangaId);
      const result = {
        mangaId,
        title,
        image: image || undefined,
        tags: [],
        medium: 'anime',
        webURL: pageUrlOf(ref),
        ageRating: ratingOf(title, genreAdult || this.isAdult(slugs, ref)),
      };
      const year = /\((\d{4})\)\s*$/.exec(title);
      if (year) result.releaseDate = year[1];
      if (ref.type === 'tv') {
        const ep = /^(?:EP|E)\.?\s*(\d+)/i.exec(label || '');
        if (ep) result.chapters = Number(ep[1]);
        result.completed = /^END/i.test(label || '');
      }
      results.push(result);
    };
    $('article.item').each((_, el) => {
      const card = $(el);
      const link = card.find('.data h3 a').first();
      add(slugOfLink(link.attr('href')), titleOf(link.text()), card.find('.poster img').first().attr('src'), cleanText(card.find('.rating').first().text()));
    });
    $('.result-item').each((_, el) => {
      const card = $(el);
      const link = card.find('.title a').first();
      add(slugOfLink(link.attr('href')), titleOf(link.text()), card.find('.thumbnail img').first().attr('src'), '');
    });
    const more = html.indexOf(`/page/${page + 1}/`) !== -1;
    return { results, metadata: results.length > 0 && more ? { page: page + 1 } : undefined };
  }

  titlePage(ref) {
    const key = ref.type + '~' + ref.slug;
    const hit = this.titles.get(key);
    if (hit && Date.now() - hit.at < 180000) return hit.promise;
    const promise = this.requestHTML(pageUrlOf(ref)).then((html) => {
      if (!/<h1[^>]*>/.test(html)) throw new Error('KissAsian has no page for this title');
      return html;
    });
    this.titles.set(key, { at: Date.now(), promise });
    promise.catch(() => {
      const now = this.titles.get(key);
      if (now && now.promise === promise) this.titles.delete(key);
    });
    return promise;
  }

  async getMangaDetails(mangaId) {
    const ref = parseId(mangaId);
    const html = await this.titlePage(ref);
    const $ = cheerio.load(html);
    const title = titleOf($('.sheader h1').first().text());
    if (!title) throw new Error('KissAsian has no page for this title');
    const genres = [];
    $('.sgeneros a').each((_, el) => {
      const label = titleOf($(el).text());
      if (label && genres.indexOf(label) === -1) genres.push(label);
    });
    const adult = genres.some((g) => HIDDEN_GENRES.indexOf(g.toLowerCase()) !== -1);
    const synopsis = [];
    $('#info .wp-content > p').each((_, el) => {
      const text = cleanText($(el).text());
      if (text) synopsis.push(text);
    });
    const result = {
      title,
      desc: synopsis.join('\n\n'),
      tags: genres.filter((g) => HIDDEN_GENRES.indexOf(g.toLowerCase()) === -1),
      webURL: pageUrlOf(ref),
      medium: 'anime',
      ageRating: ratingOf(title, adult),
      status: ref.type === 'movie' ? 'COMPLETED' : 'UNKNOWN',
    };
    const poster = $('.sheader .poster img').first().attr('src');
    if (poster) result.image = poster;
    const backdrop = $('.backdrop-image').first().attr('src');
    if (backdrop) result.banner = backdrop;
    const original = cleanText($('.custom_fields').filter((_, el) => /original title/i.test($(el).text())).first().find('.valor').text());
    if (original && original !== title && original.toLowerCase() !== title.replace(/\s*\(\d{4}\)\s*$/, '').toLowerCase()) result.altTitles = [original];
    const year = /\((\d{4})\)\s*$/.exec(title);
    if (year) result.releaseDate = year[1];
    if (ref.type === 'tv') {
      const data = playerData(html);
      const videos = data ? data.videos : [];
      if (videos.some((v) => v && v.upcoming === true)) result.status = 'ONGOING';
    }
    return { mangaInfo: result };
  }

  async getChapters(mangaId) {
    const ref = parseId(mangaId);
    const html = await this.titlePage(ref);
    const data = playerData(html);
    const videos = (data ? data.videos : []).filter((v) => v && v.id && cleanText(v.videoUrl) && v.upcoming !== true);
    if (!videos.length) throw new Error('KissAsian lists no episodes for this title yet');
    if (ref.type === 'movie') return [{ id: String(videos[0].id), name: 'Movie', number: 1 }];
    const seasons = new Set();
    const rows = videos.map((v, i) => {
      const key = episodeKey(v.id) || { season: 1, number: i + 1 };
      seasons.add(key.season);
      return { id: String(v.id), name: `Episode ${key.number}`, number: key.number, season: key.season };
    });
    rows.sort((a, b) => b.season - a.season || b.number - a.number);
    return rows.map((row) => {
      const season = row.season;
      delete row.season;
      if (seasons.size > 1) {
        row.season = String(season);
        row.seasonName = `Season ${season}`;
      }
      return row;
    });
  }

  async getVideos(mangaId, chapterId) {
    const ref = parseId(mangaId);
    const html = await this.titlePage(ref);
    const data = playerData(html);
    const video = (data ? data.videos : []).filter((v) => v && String(v.id) === String(chapterId))[0];
    if (!video || !cleanText(video.videoUrl)) throw new Error('KissAsian has no video for this episode yet');

    const checked = checkVideo(video.videoUrl);
    if (checked.error) throw new Error(checked.error);

    const subtitles = [];
    const seen = new Set();
    (video.subtitles || []).forEach((t) => {
      const url = cleanText(t && (t.file || t.url));
      if (!/^https?:\/\//i.test(url) || seen.has(url) || hostIn(hostOf(url), DEAD_SUBTITLE_HOSTS)) return;
      seen.add(url);
      const entry = { url, label: languageLabel(t), language: languageOf(t) };
      const format = (/\.(vtt|srt|ass|ssa)(?:[?#]|$)/i.exec(url) || [])[1];
      if (format) entry.format = format.toLowerCase();
      subtitles.push(entry);
    });
    subtitles.sort((a, b) => (b.language === 'en' ? 1 : 0) - (a.language === 'en' ? 1 : 0));
    const usable = await this.withoutNotices(subtitles);

    const names = usable.map((t) => t.label);
    const soft = names.length ? ' Softsub: ' + (names.length <= 3 ? names.join(', ') : `${names[0]} and ${names.length - 1} more`) : '';
    const headers = { Referer: SITE + '/' };
    if (hostIn(checked.host, NEEDS_AGENT_HOSTS)) headers['User-Agent'] = UA;
    const entry = { url: checked.url, quality: (checked.isHls ? 'Auto' : 'Direct') + soft, type: checked.isHls ? 'hls' : 'mp4', server: SERVER, headers };
    if (usable.length) entry.subtitles = usable;
    return [entry];
  }

  async withoutNotices(subtitles) {
    const keep = [];
    const probed = new Map();
    for (const t of subtitles) {
      const host = hostOf(t.url);
      if (!hostIn(host, NOTICE_HOSTS)) {
        keep.push(t);
        continue;
      }
      if (!probed.has(host)) {
        const hit = this.notices.get(host);
        if (hit && Date.now() - hit.at < 30 * 60 * 1000) probed.set(host, hit.notice);
        else {
          let notice = false;
          try {
            const response = await this.send({ url: t.url, method: 'GET', headers: { 'User-Agent': UA } });
            notice = response.status === 200 && /surreptitiously using content from Kisskh/i.test(String(response.data || '').slice(0, 2000));
          } catch (e) {
            if (e && (e.kind === 'challenge' || e.kind === 'blocked' || /allowed hosts/i.test(String(e.message)))) throw e;
          }
          this.notices.set(host, { at: Date.now(), notice });
          probed.set(host, notice);
        }
      }
      if (!probed.get(host)) keep.push(t);
    }
    return keep;
  }

  async getChapterDetails(mangaId, chapterId) {
    return { id: chapterId, mangaId, pages: [] };
  }

  async send(request) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const asked = attempt === 0 ? request : Object.assign({}, request, { url: request.url + (request.url.indexOf('?') === -1 ? '?' : '&') + '_r=1' });
        const response = await this.requests.schedule(App.createRequest(asked));
        if (response.status >= 500 && attempt === 0) {
          last = new Error(`KissAsian HTTP ${response.status}`);
          continue;
        }
        return response;
      } catch (e) {
        if (e && (e.kind === 'challenge' || e.kind === 'blocked')) throw e;
        last = e;
      }
    }
    throw last;
  }

  async requestHTML(url) {
    const response = await this.send({ url, method: 'GET', headers: { 'User-Agent': UA } });
    if (response.status < 200 || response.status >= 300) throw new Error(`KissAsian HTTP ${response.status}`);
    return String(response.data || '');
  }

  async requestJSON(url) {
    const response = await this.send({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (response.status < 200 || response.status >= 300) throw new Error(`KissAsian HTTP ${response.status}`);
    try {
      return JSON.parse(response.data);
    } catch (e) {
      throw new Error('KissAsian answered a page that is not data');
    }
  }
}

module.exports = { Source };

(() => {
  const RULES = [
    {
      match: (u) => /^https?:\/\/image\.tmdb\.org\/t\/p\/(w\d+|original)\//.test(u),
      low: (u, kind) => {
        const have = /\/t\/p\/w(\d+)\//.exec(u);
        const want = kind === 'backdrop' ? 780 : 185;
        return have && Number(have[1]) <= want ? u : u.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w' + want + '/');
      },
      high: (u, kind) => {
        if (/\/t\/p\/original\//.test(u)) return u;
        const have = Number(/\/t\/p\/w(\d+)\//.exec(u)[1]);
        return kind === 'backdrop' || have >= 780 ? u : u.replace(/\/t\/p\/w\d+\//, '/t/p/w780/');
      },
    },
  ];
  const hostOf = (u) => (/^https?:\/\/([^/?#]+)/i.exec(u) || [])[1];
  const made = new Set();
  const swap = (url, level, kind) => {
    if (typeof url !== 'string' || made.has(level + url)) return url;
    let out = url;
    for (const rule of RULES) {
      if (rule[level] && (!rule.hosts || rule.hosts.includes(hostOf(out))) && rule.match(out)) out = rule[level](out, kind);
    }
    if (out !== url) made.add(level + out);
    return out;
  };
  const resize = (item, level) => {
    if (!item) return item;
    const copy = Object.assign({}, item);
    if (copy.image) copy.image = swap(copy.image, level, 'image');
    if (copy.backdrop) copy.backdrop = swap(copy.backdrop, level, 'backdrop');
    return copy;
  };
  const wrap = (name, apply) => {
    const original = Source.prototype[name];
    Source.prototype[name] = async function (...args) {
      const result = await original.apply(this, args);
      const level = App.getSourceSetting('coverQuality');
      return result && (level === 'low' || level === 'high') ? apply(result, level) : result;
    };
  };
  wrap('getSearchResults', (result, level) =>
    Array.isArray(result.results) ? Object.assign({}, result, { results: result.results.map((item) => resize(item, level)) }) : result);
  wrap('getMangaDetails', (result, level) =>
    result.mangaInfo ? Object.assign({}, result, { mangaInfo: resize(result.mangaInfo, level) }) : result);
})();
