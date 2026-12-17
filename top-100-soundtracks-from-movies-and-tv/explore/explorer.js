'use strict';
function parseYouTubeUrl(candidate) {
  try {
    var url = new URL(candidate);
    var host = url.hostname.toLowerCase();
    var id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      id = url.pathname.indexOf("/embed/") === 0
        ? url.pathname.split("/")[2] || ""
        : url.searchParams.get("v") || "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { id: id, url: url } : null;
  } catch (err) { return null; }
}

function getYouTubeVideoId(youtube) {
  if (!youtube || typeof youtube !== "object") return "";
  var id = String(youtube.video_id || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(id)) return id;
  var parsed = parseYouTubeUrl(youtube.url) || parseYouTubeUrl(youtube.embed_src);
  return parsed ? parsed.id : "";
}

function getYouTubeStartSeconds(youtube, videoId) {
  if (!youtube || !videoId) return 0;
  var candidates = [youtube.url, youtube.embed_src];
  for (var i = 0; i < candidates.length; i++) {
    var parsed = parseYouTubeUrl(candidates[i]);
    if (!parsed || parsed.id !== videoId) continue;
    var query = parsed.url.searchParams;
    var raw = query.get("t") || query.get("start") || new URLSearchParams(parsed.url.hash.slice(1)).get("t") || "";
    var seconds;
    if (/^\d+$/.test(raw)) seconds = Number(raw);
    else {
      var parts = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
      if (!parts || !raw) continue;
      seconds = Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
    }
    if (Number.isSafeInteger(seconds) && seconds >= 0) return seconds;
  }
  return 0;
}

const byId = id => document.getElementById(id);
const query = byId('query');
const artist = byId('artist');
const year = byId('year');
const results = byId('results');
const player = byId('player');
const soundtrack = byId('soundtrack');
let mode = 'played';
let returnFocus;
let soundtracks = [];


function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, action) {
  const node = element('button', label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function play(song) {
  const id = getYouTubeVideoId(song.youtube);
  const src = new URL('https://www.youtube-nocookie.com/embed/' + id);
  src.search = new URLSearchParams({ autoplay: '1', playsinline: '1', cc_load_policy: '0' });
  const start = getYouTubeStartSeconds(song.youtube, id);
  if (start) src.searchParams.set('start', start);
  openPlayer(song.song + ' · ' + song.artist, src.href);
}

function openPlayer(label, src, audio = false) {
  returnFocus = document.activeElement;
  player.hidden = false;
  byId('playing').textContent = label;
  let media = player.querySelector('iframe, audio');
  const tag = audio ? 'audio' : 'iframe';
  if (media?.localName !== tag) {
    media?.remove();
    media = element(tag);
    if (audio) media.controls = true;
    else {
      media.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      media.allowFullscreen = true;
    }
    player.append(media);
  }
  media.title = label;
  if (media.src !== src) media.src = src;
  if (audio) media.play().catch(() => {});
  byId('close').focus({ preventScroll: true });
  const bounds = player.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > innerHeight) player.scrollIntoView({ block: 'nearest' });
}

byId('close').addEventListener('click', () => {
  player.querySelector('iframe, audio')?.remove();
  player.hidden = true;
  (returnFocus?.isConnected ? returnFocus : soundtrack).focus({ preventScroll: true });
});

function pivot(name) {
  query.value = '';
  year.value = '';
  artist.value = name;
  render();
  artist.focus();
}

function songRow(song) {
  const row = element('div');
  row.className = 'song';
  const label = element('div');
  label.append(element('strong', song.song), element('br'), element('span', song.artist));
  row.append(label);
  if (getYouTubeVideoId(song.youtube)) {
    const playButton = button('Play video', () => play(song));
    playButton.className = 'play';
    playButton.setAttribute('aria-label', 'Play video for ' + song.song);
    row.append(playButton);
  }
  if (song.artist && song.artist !== artist.value) {
    const more = button('More by artist', () => pivot(song.artist));
    more.setAttribute('aria-label', 'More played songs by ' + song.artist);
    row.append(more);
  }
  return row;
}

function audioSource(media) {
  const apple = media?.applemusic;
  if (apple?.previewUrl?.startsWith('https://')) return { url: apple.previewUrl, audio: true };
  if (apple?.url?.startsWith('https://music.apple.com/') && new URL(apple.url).searchParams.has('i')) {
    return { url: apple.url.replace('https://music.apple.com/', 'https://embed.music.apple.com/') };
  }
  const spotify = media?.spotify?.url?.match(/^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]+)(?:[/?#]|$)/);
  return spotify ? { url: 'https://open.spotify.com/embed/track/' + spotify[1] } : null;
}

function albumDetails(group) {
  const album = element('div');
  album.className = 'album';
  for (const [provider, host, label] of [
    ['applemusic', 'music.apple.com', 'Apple Music album'],
    ['spotify', 'open.spotify.com', 'Spotify album']
  ]) {
    const url = group.album_links?.[provider]?.url;
    if (!url?.startsWith('https://' + host + '/')) continue;
    const link = element('a', label);
    link.href = url;
    album.append(link);
  }
  if (!group.listing.length) album.append(element('p', 'Album track list unavailable.'));
  const tracks = element('ol');
  tracks.className = 'tracks';
  for (const track of group.listing) {
    const item = element('li');
    const row = element('div');
    row.className = 'song';
    const label = element('div');
    label.append(element('strong', track.song), element('br'), element('span', track.artist));
    row.append(label);
    const source = audioSource(track.media);
    if (source) {
      const preview = button('Listen', () => openPlayer(track.song + ' · ' + track.artist, source.url, source.audio));
      preview.className = 'play';
      preview.setAttribute('aria-label', 'Listen to ' + track.song);
      row.append(preview);
    }
    item.append(row);
    tracks.append(item);
  }
  album.append(tracks);
  return album;
}

let matches = [];

function renderSelection() {
  const match = matches.find(({ group }) => String(group.rank) === soundtrack.value);
  byId('played').setAttribute('aria-pressed', String(mode === 'played'));
  byId('all').setAttribute('aria-pressed', String(mode === 'all'));
  results.replaceChildren();
  if (!match) return;
  const { group, songs } = match;
  if (mode === 'all') results.append(albumDetails(group));
  else if (songs.length) results.append(...songs.map(songRow));
  else results.append(element('p', 'No played songs for this selection.'));
  results.scrollTop = 0;
}

function render() {
  const needle = query.value.trim().toLocaleLowerCase();
  const includes = value => String(value ?? '').toLocaleLowerCase().includes(needle);
  const selectedRank = soundtrack.value;
  matches = [];
  for (const group of soundtracks) {
    if (year.value && String(group.year) !== year.value) continue;
    const groupMatch = includes(group.movie);
    const songs = group.songs.filter(song =>
      (!artist.value || song.artist === artist.value) &&
      (groupMatch || includes(song.song) || includes(song.artist)));
    if (songs.length || (!artist.value && groupMatch)) matches.push({ group, songs });
  }
  soundtrack.replaceChildren(...matches.map(({ group }) => new Option(
    '#' + group.rank + ' · ' + group.movie + (group.year ? ' (' + group.year + ')' : ''), group.rank)));
  if (matches.some(({ group }) => String(group.rank) === selectedRank)) soundtrack.value = selectedRank;
  soundtrack.disabled = !matches.length;
  const count = matches.length;
  byId('status').textContent = count ? count + (count === 1 ? ' soundtrack' : ' soundtracks') : 'No soundtracks match these filters.';
  renderSelection();
}

soundtrack.addEventListener('change', renderSelection);
for (const view of ['played', 'all']) {
  byId(view).addEventListener('click', () => {
    mode = view;
    renderSelection();
  });
}

async function get(name) {
  const response = await fetch('../' + name, { cache: 'no-store' });
  if (!response.ok) throw new Error(name + ' returned ' + response.status);
  return response.json();
}

async function start() {
  const [groups, media, albums, playedYouTube] = await Promise.all([
    get('part2_reconciled.json'),
    get('media-links.json'),
    get('soundtrack-albums.json'),
    get('played-youtube.json').catch(() => null)
  ]);
  soundtracks = groups.map(group => {
    const edition = albums[String(group.rank)];
    const listing = edition?.listing ?? group.listing ?? [];
    const tracksByPlay = new Map(listing.filter(track => track.playedId != null)
      .map(track => [String(track.playedId), track]));
    const songs = (group.songs ?? []).map(song => {
      const youtube = { ...tracksByPlay.get(String(song.id))?.media, ...media.tracks?.[song.id] }.youtube;
      return { ...song, youtube: getYouTubeVideoId(youtube) ? youtube : playedYouTube?.tracks?.[song.id] };
    });
    return { ...group, ...edition, listing, songs };
  }).sort((a, b) => a.rank - b.rank);
  const artists = new Set(soundtracks.flatMap(group => group.songs.map(song => song.artist)).filter(Boolean));
  for (const name of [...artists].sort((a, b) => a.localeCompare(b))) artist.add(new Option(name, name));
  const years = new Set(soundtracks.map(group => String(group.year ?? '')).filter(Boolean));
  for (const value of [...years].sort((a, b) => Number(b) - Number(a))) year.add(new Option(value, value));
  query.addEventListener('input', render);
  artist.addEventListener('change', render);
  year.addEventListener('change', render);
  byId('clear').addEventListener('click', () => {
    query.value = artist.value = year.value = '';
    render();
  });
  render();
}

start().catch(error => {
  byId('status').textContent = 'Could not load the soundtrack data. Reload to try again.';
  console.error(error);
});
