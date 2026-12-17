export const dimensions = {
  artist: ['Artists', 'Popular artists'],
  production: ['Movies & TV', 'Movies & TV'],
  credits: ['Directors', 'Directors & creators'],
  franchise: ['Franchises', 'Franchises & universes'],
  decade: ['Screen decades', 'Movie & TV release decades'],
  recording: ['Song decades', 'Song release decades']
};

const clean = value => String(value ?? '').replace(/\\(['"])/g, '$1').trim();
const unique = values => [...new Set(values.map(clean).filter(Boolean))];
const yearOf = value => clean(value).match(/\b(?:18|19|20)\d{2}\b/)?.[0] || '';
const decadeOf = year => year ? Math.floor(Number(year) / 10) * 10 + 's' : '';
const normalize = value => clean(value).normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const validVideo = value => /^[\w-]{11}$/.test(value || '');

function parseYouTube(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (url.hostname === 'youtu.be') return { url, id: url.pathname.split('/')[1] };
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) return null;
    const id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)/)?.[1];
    return { url, id };
  } catch {
    return null;
  }
}

function videoFor(media) {
  if (!media) return null;
  const links = [media.url, media.embed_src].map(parseYouTube).filter(Boolean);
  const id = validVideo(media.video_id) ? media.video_id : links.find(link => validVideo(link.id))?.id;
  if (!id) return null;
  let start = 0;
  for (const { url, id: linkedId } of links) {
    if (linkedId !== id) continue;
    const value = url.searchParams.get('t') || url.searchParams.get('start') ||
      new URLSearchParams(url.hash.slice(1)).get('t') || '';
    const parts = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    if (!value || (!/^\d+$/.test(value) && !parts)) continue;
    start = parts ? Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0) : Number(value);
    if (Number.isSafeInteger(start)) break;
    start = 0;
  }
  const url = new URL('https://www.youtube.com/watch');
  url.searchParams.set('v', id);
  if (start) url.searchParams.set('t', start + 's');
  return { id, start, url: url.href };
}

export function buildCatalog(feed, media, metadata, attribution) {
  const bySong = new Map();
  const franchiseProductions = new Map();
  const songIds = new Set(feed.map(row => String(row.id)));
  for (const [productionKey, production] of Object.entries(metadata.productions)) {
    if (production.song_ids?.some(id => songIds.has(String(id)))) {
      for (const group of unique([...(production.franchises || []), ...(production.universes || [])])) {
        if (!franchiseProductions.has(group)) franchiseProductions.set(group, new Set());
        franchiseProductions.get(group).add(productionKey);
      }
    }
    for (const id of production.song_ids || []) {
      const key = String(id);
      if (!bySong.has(key)) bySong.set(key, []);
      bySong.get(key).push(production);
    }
  }
  return feed.map(row => {
    const id = String(row.id);
    const artist = clean(row.artist);
    const title = clean(row.song);
    const extra = row.additional_data || {};
    const year = yearOf(extra.movie_year);
    const movie = clean(extra.movie);
    const primary = year && movie && !movie.endsWith('(' + year + ')') ? movie + ' (' + year + ')' : movie;
    const productions = bySong.get(id) || [];
    const credited = unique(attribution.song_overrides[id] || []);
    const mapped = unique(attribution.artist_mappings[artist] || []);
    const categories = {
      artist: credited.length ? credited : mapped.length ? mapped : unique([artist]),
      production: unique([primary]),
      credits: unique(productions.flatMap(p => p.directors?.length ? p.directors : p.creators || [])),
      franchise: unique(productions.flatMap(p => [...(p.franchises || []), ...(p.universes || [])]))
        .filter(group => franchiseProductions.get(group)?.size >= 2),
      year: unique([year]),
      decade: unique([decadeOf(year)]),
      recording: unique([decadeOf(yearOf(row.releaseDate))]),
      genre: unique(Array.isArray(row.genres) ? row.genres : Array.from(clean(row.genre).matchAll(/s:\d+:"([^"]+)";/g), match => match[1]))
    };
    const youtube = media.tracks[id]?.youtube;
    const searchLink = parseYouTube(youtube?.search_url)?.url;
    return {
      id, title, artist, primary, year, categories, rank: Number(row.rank),
      video: videoFor(youtube), searchUrl: searchLink?.pathname === '/results' ? searchLink.href : '',
      searchFields: [title, artist, movie, primary, row.album, extra.other, row.rank,
        ...Object.values(categories).flat()].map(normalize)
    };
  });
}

export function matchingSongs(songs, filters, query, excludedDimension) {
  const terms = Array.from(query.replace(/[“”]/g, '"').matchAll(/"([^"]*)"?|[^"\s]+/g),
    match => ({ text: normalize(match[1] ?? match[0]), phrase: match[1] !== undefined }))
    .filter(term => term.text);
  const selections = Object.entries(filters).filter(([dimension]) => dimension !== excludedDimension);
  return songs.filter(song => selections.every(([dimension, value]) => song.categories[dimension].includes(value)) &&
    terms.every(term => song.searchFields.some(field => term.phrase ? field === term.text : field.includes(term.text))));
}

export function facet(songs, dimension) {
  const counts = new Map();
  let covered = 0;
  for (const song of songs) {
    const categories = song.categories[dimension];
    if (categories.length) covered++;
    for (const value of categories) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return { covered, counts };
}
