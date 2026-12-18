import credits from './soundtrack-credits.js';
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
const credit = byId('credit');
const results = byId('results');
const player = byId('player');
const soundtrack = byId('soundtrack');
let mode = 'all';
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

const mediaMount = byId('media');
let queue = [];
let videoIndex = -1;
let autoAdvance = false;
let youtubePlayer = null;
let youtubeReady = false;
let youtubeApi;

function playerStatus(message) {
  byId('player-status').textContent = message;
  byId('player-status').hidden = !message;
}

function removeMedia() {
  const active = youtubePlayer;
  youtubePlayer = null;
  youtubeReady = false;
  active?.destroy();
  mediaMount.replaceChildren();
}

function revealPlayer(label) {
  player.hidden = false;
  byId('playing').textContent = label;
  playerStatus('');
  byId('back-results').focus({ preventScroll: true });
  player.scrollIntoView({ block: 'nearest' });
}

function openAudio(label, source, trigger) {
  returnFocus = trigger;
  queue = [];
  videoIndex = -1;
  removeMedia();
  byId('transport').hidden = true;
  const media = element(source.audio ? 'audio' : 'iframe');
  if (source.audio) media.controls = true;
  else media.allow = 'autoplay; encrypted-media';
  media.title = label;
  if (source.album) media.className = 'album-player';
  media.src = source.url;
  mediaMount.append(media);
  revealPlayer(label);
  if (source.audio) media.play().catch(() => {});
}

function getYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  youtubeApi ??= new Promise((resolve, reject) => {
    const script = element('script');
    script.src = 'https://www.youtube.com/iframe_api';
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    script.onerror = () => {
      youtubeApi = null;
      script.remove();
      reject();
    };
    document.head.append(script);
  });
  return youtubeApi;
}

function showVideo(index, reveal = false) {
  if (!queue[index]) return;
  videoIndex = index;
  const song = queue[index];
  const id = getYouTubeVideoId(song.youtube);
  const startSeconds = getYouTubeStartSeconds(song.youtube, id);
  const label = song.song + ' · ' + song.artist;
  byId('transport').hidden = queue.length < 2;
  byId('previous').disabled = index === 0;
  byId('next').disabled = index === queue.length - 1;
  if (reveal) revealPlayer(label);
  else {
    byId('playing').textContent = label;
    playerStatus('');
  }

  if (youtubeReady) {
    youtubePlayer.loadVideoById({ videoId: id, startSeconds });
    return;
  }
  removeMedia();
  const iframe = element('iframe');
  const url = new URL('https://www.youtube-nocookie.com/embed/' + id);
  url.search = new URLSearchParams({ autoplay: '1', playsinline: '1', enablejsapi: '1', origin: location.origin });
  if (startSeconds) url.searchParams.set('start', startSeconds);
  iframe.title = label;
  iframe.src = url.href;
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  mediaMount.append(iframe);
  getYouTubeApi().then(YT => {
    if (iframe.parentNode !== mediaMount) return;
    youtubePlayer = new YT.Player(iframe, {
      events: {
        onReady(event) { if (event.target === youtubePlayer) youtubeReady = true; },
        onStateChange(event) {
          if (event.target === youtubePlayer && event.data === YT.PlayerState.ENDED && autoAdvance) {
            showVideo(videoIndex + 1);
          }
        },
        onError(event) {
          if (event.target === youtubePlayer) playerStatus('This video could not play here.');
        }
      }
    });
  }).catch(() => {
    if (iframe.parentNode === mediaMount && autoAdvance) playerStatus('Automatic advance is unavailable. Use Next to continue.');
  });
}

function startVideos(songs, song, trigger) {
  returnFocus = trigger;
  queue = songs.filter(item => getYouTubeVideoId(item.youtube));
  autoAdvance = !song;
  showVideo(song ? queue.indexOf(song) : 0, true);
}

function focusResults() {
  const panel = byId('results-panel');
  panel.focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'start' });
}

byId('back-results').addEventListener('click', focusResults);
byId('previous').addEventListener('click', () => showVideo(videoIndex - 1));
byId('next').addEventListener('click', () => showVideo(videoIndex + 1));
byId('close').addEventListener('click', () => {
  removeMedia();
  queue = [];
  videoIndex = -1;
  player.hidden = true;
  (returnFocus?.isConnected ? returnFocus : soundtrack).focus();
});

function pivot(field, value) {
  query.value = artist.value = year.value = credit.value = '';
  if (field !== 'soundtrack') {
    if (![...field.options].some(option => option.value === value)) field.add(new Option(value, value));
    field.value = value;
  }
  render(field === 'soundtrack' ? value : undefined);
  focusResults();
}

function songInfo(song, group) {
  const info = element('div');
  info.className = 'song-info';
  info.hidden = true;
  const toggle = button('›', () => {
    info.hidden = !info.hidden;
    toggle.setAttribute('aria-expanded', String(!info.hidden));
  });
  toggle.className = 'song-chevron';
  toggle.setAttribute('aria-label', 'Explore this song: ' + song.song);
  toggle.setAttribute('aria-expanded', 'false');
  if (song.artist) info.append(button(song.artist, () => pivot(artist, song.artist)));
  info.append(button(group.movie, () => pivot('soundtrack', String(group.rank))));
  for (const name of group.people) info.append(button(name, () => pivot(credit, name)));
  if (group.year) info.append(button(String(group.year), () => pivot(year, String(group.year))));
  return { toggle, info };
}

function songRow(song, group, songs, source = null) {
  const row = element('div');
  row.className = 'song';
  const { toggle, info } = songInfo(song, group);
  const label = element('div');
  label.className = 'song-label';
  label.append(element('strong', song.song), element('br'), element('span', song.artist));
  row.append(toggle, label);
  if (source || (mode === 'played' && getYouTubeVideoId(song.youtube))) {
    const playButton = button(source ? 'Listen' : 'Watch', event => {
      if (source) openAudio(song.song + ' · ' + song.artist, source, event.currentTarget);
      else startVideos(songs, song, event.currentTarget);
    });
    playButton.setAttribute('aria-label', (source ? 'Listen to ' : 'Watch ') + song.song);
    row.append(playButton);
  }
  row.append(info);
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

function albumDetails(group, listing) {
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
  if (!listing.length) album.append(element('p', 'No album tracks match this selection.'));
  const tracks = element('ol');
  tracks.className = 'tracks';
  for (const track of listing) {
    const item = element('li');
    item.value = group.listing.indexOf(track) + 1;
    item.append(songRow(track, group, [], audioSource(track.media)));
    tracks.append(item);
  }
  album.append(tracks);
  return album;
}

let matches = [];

const playMatches = byId('play-matches');
playMatches.addEventListener('click', event => {
  const match = matches.find(({ group }) => String(group.rank) === soundtrack.value);
  if (match && mode === 'played') startVideos(match.songs, null, event.currentTarget);
});

function albumPlayback(group) {
  return [['spotify', 'Spotify', 'open.spotify.com'], ['applemusic', 'Apple Music', 'music.apple.com']]
    .flatMap(([provider, label, host]) => {
      const url = group?.album_links?.[provider]?.url;
      if (!url?.startsWith(`https://${host}/`)) return [];
      const album = new URL(url);
      if (!album.pathname.includes('/album/') || album.searchParams.has('i')) return [];
      const coverage = provider === 'applemusic' ? group.apple_coverage
        : group.spotify_coverage?.album_url === url ? group.spotify_coverage : null;
      const count = coverage?.total > 0 && (coverage.unknown || 0) < coverage.total
        ? ` · ${coverage.playable}/${coverage.total}` : '';
      const embed = provider === 'spotify'
        ? 'https://open.spotify.com/embed' + album.pathname
        : 'https://embed.music.apple.com' + album.pathname;
      return [{ label: `Play ${label} album${count}`, url: embed, album: true }];
    });
}

function renderSelection() {
  const match = matches.find(({ group }) => String(group.rank) === soundtrack.value);
  const group = match?.group;
  const creditsLabel = byId('soundtrack-credit');
  const actions = albumPlayback(group);
  const directors = group?.credits.directors || [];
  const people = directors.length ? directors : group?.credits.creators || [];
  byId('album-actions').hidden = !actions.length;
  creditsLabel.hidden = !people.length;
  creditsLabel.textContent = people.length
    ? (directors.length ? 'Directed by ' : 'Created by ') + people.join(', ') : '';
  byId('album-actions').replaceChildren(...actions.map(source =>
    button(source.label, event => openAudio(group.edition || group.movie, source, event.currentTarget))));
  byId('played').setAttribute('aria-pressed', String(mode === 'played'));
  byId('all').setAttribute('aria-pressed', String(mode === 'all'));
  results.replaceChildren();
  const count = mode === 'played' ? match?.songs.filter(song => getYouTubeVideoId(song.youtube)).length : 0;
  playMatches.hidden = !count;
  if (count) playMatches.textContent = `Play ${count} matching ${count === 1 ? 'video' : 'videos'}`;
  if (!match) return;
  const { songs, listing } = match;
  if (mode === 'all') results.append(albumDetails(group, listing));
  else if (songs.length) results.append(...songs.map(song => songRow(song, group, songs)));
  else results.append(element('p', 'No played songs for this selection.'));
}

function matchingSoundtracks(excludedPicker) {
  const needle = query.value.trim().toLocaleLowerCase();
  const includes = value => String(value ?? '').toLocaleLowerCase().includes(needle);
  const selectedArtist = excludedPicker === artist ? '' : artist.value;
  const selectedYear = excludedPicker === year ? '' : year.value;
  const selectedCredit = excludedPicker === credit ? '' : credit.value;
  const matching = [];
  for (const group of soundtracks) {
    if (selectedYear && String(group.year) !== selectedYear) continue;
    if (selectedCredit && !group.people.includes(selectedCredit)) continue;
    const groupMatch = includes(group.movie) || group.people.some(includes);
    const matchesTrack = song =>
      (!selectedArtist || song.artist === selectedArtist) &&
      (groupMatch || includes(song.song) || includes(song.artist));
    const songs = group.songs.filter(matchesTrack);
    const listing = group.listing.filter(matchesTrack);
    if ((mode === 'played' ? songs.length : listing.length) || (!selectedArtist && groupMatch)) {
      matching.push({ group, songs, listing });
    }
  }
  return matching;
}

function updatePicker(picker, allLabel, values, sort) {
  const selected = picker.value;
  const options = new Set(values.filter(Boolean));
  const choices = [...options].sort(sort).map(value => new Option(value, value));
  if (selected && !options.has(selected)) choices.unshift(new Option(selected + ' (no matches)', selected));
  picker.replaceChildren(new Option(allLabel, ''), ...choices);
  picker.value = selected;
}

function render(preferredRank) {
  byId('credit-summary').textContent = credit.value
    ? 'Directors & Creators · ' + credit.value : 'Directors & Creators';
  const selectedRank = typeof preferredRank === 'string' ? preferredRank : soundtrack.value;
  const byName = (a, b) => a.localeCompare(b);
  updatePicker(artist, 'All artists', matchingSoundtracks(artist).flatMap(match =>
    (mode === 'played' ? match.songs : match.listing).map(song => song.artist)), byName);
  updatePicker(year, 'All years', matchingSoundtracks(year).map(({ group }) => String(group.year ?? '')),
    (a, b) => Number(b) - Number(a));
  updatePicker(credit, 'All directors and creators', matchingSoundtracks(credit).flatMap(({ group }) => group.people), byName);
  matches = matchingSoundtracks();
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
    render();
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
    const production = credits[`${group.movie}|${group.year}`] || {};
    const people = [...new Set([...(production.directors || []), ...(production.creators || [])])];
    return { ...group, ...edition, listing, songs, credits: production, people };
  }).sort((a, b) => a.rank - b.rank);
  credit.addEventListener('change', render);
  query.addEventListener('input', render);
  artist.addEventListener('change', render);
  year.addEventListener('change', render);
  byId('clear').addEventListener('click', () => {
    query.value = artist.value = year.value = credit.value = '';
    render();
  });
  render();
}

start().catch(error => {
  byId('status').textContent = 'Could not load the soundtrack data. Reload to try again.';
  console.error(error);
});
