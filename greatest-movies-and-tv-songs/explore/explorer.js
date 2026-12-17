import { buildCatalog, dimensions, facet, matchingSongs } from './catalog.js?v=3';

const $ = id => document.getElementById(id);
const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const defaultDimension = 'artist';
const state = { view: 'explore', dimension: defaultDimension, filters: {}, query: '', sort: 'rank', limit: 8 };
const playback = { queue: [], index: -1, autoAdvance: false, player: null, ready: false, playing: false, failed: false };
let catalog = [];
let results = [];
let loaded = false;
const scroll = { explore: 0, results: 0, watch: 0 };
let browseView = 'explore';
let browseTrigger;
const desktop = matchMedia('(min-width: 1000px) and (min-height: 600px) and (orientation: landscape)');

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function action(label, handler) {
  const button = element('button', label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

function currentSong() { return playback.queue[playback.index]; }

const shortLandscape = matchMedia('(orientation: landscape) and (max-height: 480px)');

function scroller(view = state.view) {
  if (shortLandscape.matches) return document.scrollingElement;
  if (view !== 'watch') return $('panels');
  return desktop.matches ? $('watch') : document.querySelector('.workspace');
}

function setView(view, remember = true) {
  if (remember && view !== state.view) scroll[state.view] = scroller().scrollTop;
  state.view = view;
  if (view !== 'watch') browseView = view;
  document.body.dataset.view = view;
  $('back-explore').hidden = view !== 'results';
  $('view-results').hidden = view !== 'explore';
  document.querySelector('.navigation').hidden = view === 'watch';
  $('back-to-browse').textContent = browseView === 'results' ? '‹ Results' : '‹ Explore';
  renderResultsLink();
  // Keep one iframe mounted. Only its container changes size.
  $('explore').hidden = browseView !== 'explore';
  $('results').hidden = browseView !== 'results';
  $('watch').dataset.expanded = String(view === 'watch');
  updatePlayerAccess();
  $('watch-details').hidden = view !== 'watch' || !currentSong();
  scroller().scrollTop = scroll[view];
}

function selectDimension(dimension) {
  state.dimension = dimension;
  state.limit = 8;
  $('chart-sort').value = ['decade', 'recording'].includes(dimension) ? 'label' : 'count';
  renderChart();
  renderDimensions();
  $('dimensions').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

function selectFilter(dimension, value, toggle = false) {
  if (toggle && state.filters[dimension] === value) delete state.filters[dimension];
  else state.filters[dimension] = value;
  render();
}

function renderDimensions() {
  if ($('dimensions').children.length === 0) {
    for (const [key, [label, fullLabel]] of Object.entries(dimensions)) {
      const button = action(label, () => selectDimension(key));
      button.dataset.dimension = key;
      button.setAttribute('aria-label', fullLabel);
      $('dimensions').append(button);
    }
  }
  for (const button of $('dimensions').children) button.setAttribute('aria-pressed', button.dataset.dimension === state.dimension);
}

function renderChart(focusValue) {
  const { dimension, filters, query } = state;
  const candidates = matchingSongs(catalog, filters, query, dimension);
  const { counts, covered } = facet(candidates, dimension);
  $('chart-title').textContent = dimensions[dimension][1];
  $('coverage').textContent = dimension === 'franchise'
    ? 'Groups with at least two productions in the countdown.'
    : covered < candidates.length ? `${covered} of ${candidates.length} songs have this information.` : '';
  const entries = [...counts].sort((a, b) => ($('chart-sort').value === 'count' ? b[1] - a[1] : 0) || compare(a[0], b[0]));
  const max = Math.max(1, ...counts.values());
  const rows = entries.slice(0, state.limit).map(([value, count]) => {
    const selected = filters[dimension] === value;
    const button = action('', () => {
      selectFilter(dimension, value, true);
      [...$('bars').children].find(row => row.dataset.value === value)?.focus({ preventScroll: true });
    });
    button.className = 'bar-row';
    button.dataset.value = value;
    button.setAttribute('aria-pressed', selected);
    button.setAttribute('aria-label', `${value}, ${count} ${count === 1 ? 'song' : 'songs'}`);
    const label = element('span', '', 'bar-label');
    label.append(element('span', (selected ? '✓ ' : '') + value), element('b', String(count)));
    const meter = element('span', '', 'meter');
    meter.setAttribute('aria-hidden', 'true');
    const fill = element('span');
    fill.style.width = 100 * count / max + '%';
    meter.append(fill);
    button.append(label, meter);
    return button;
  });
  $('bars').replaceChildren(...(rows.length ? rows : [element('p', 'No categories match. Try removing a filter or changing your search.', 'muted')]));
  $('more').hidden = entries.length <= state.limit;
  $('more').textContent = `Show more (${entries.length - state.limit} remaining)`;
  if (focusValue !== undefined) rows[focusValue]?.focus();
}

function renderResultsLink() {
  const count = results.length;
  const narrowed = Boolean(state.query || Object.keys(state.filters).length);
  const link = $('view-results');
  link.disabled = state.view === 'explore' && count === 0;
  link.classList.toggle('primary', state.view === 'explore' && narrowed && count > 0);
  link.textContent = count ? `View ${count.toLocaleString()} ${count === 1 ? 'song' : 'songs'} →` : 'No matching songs';
  $('chart-guide').textContent = narrowed
    ? 'Switch dimensions to narrow your selection further.'
    : 'Tap a row to narrow the countdown.';
}

function renderContext() {
  const count = results.length;
  const localCount = count.toLocaleString();
  $('count').textContent = `${localCount} matching ${count === 1 ? 'song' : 'songs'}`;
  renderResultsLink();
  const chips = [];
  for (const [dimension, value] of Object.entries(state.filters)) {
    const chip = action(value + ' ×', () => {
      delete state.filters[dimension];
      render();
      ($('filters').querySelector('button') || $('search')).focus();
    });
    chip.setAttribute('aria-label', `Remove ${dimensions[dimension][0]} filter ${value}`);
    chips.push(chip);
  }
  if (state.query) {
    const chip = action('“' + state.query + '” ×', () => {
      state.query = '';
      $('search').value = '';
      render();
      $('search').focus();
    });
    chip.setAttribute('aria-label', 'Remove search ' + state.query);
    chips.push(chip);
  }
  $('filters').replaceChildren(...chips);
  $('clear').hidden = !chips.length;
}

function songExploreButtons(song) {
  return Object.keys(dimensions).flatMap(dimension =>
    song.categories[dimension].map(value => action(
      dimension === 'recording' ? `Song · ${value}` :
      dimension === 'decade' ? `Screen · ${value}` : value, () => {
      state.filters = { [dimension]: value };
      state.query = '';
      $('search').value = '';
      selectDimension(dimension);
      render();
      scroll.explore = 0;
      scroll.results = 0;
      setView('results');
      ($('play-results').disabled ? $('back-explore') : $('play-results')).focus({ preventScroll: true });
    })));
}

function renderResults() {
  const order = {
    artist: (a, b) => compare(a.artist, b.artist),
    title: (a, b) => compare(a.title, b.title),
    year: (a, b) => Number(a.year || 9999) - Number(b.year || 9999),
    rank: () => 0
  }[state.sort];
  results.sort((a, b) => order(a, b) || a.rank - b.rank);
  const videoCount = results.filter(song => song.video).length;
  $('play-results').disabled = videoCount === 0;
  $('play-results').textContent = videoCount
    ? `Play ${videoCount.toLocaleString()} matching ${videoCount === 1 ? 'video' : 'videos'}`
    : 'No matching videos';
  $('songs').replaceChildren(...results.map(song => {
    const row = element('li');
    const labels = element('div');
    labels.append(element('strong', song.title), element('p', [song.artist, song.primary].filter(Boolean).join(' · '), 'muted'));
    let watch;
    if (song.video) {
      watch = action('Watch', event => startSequence(song, event.currentTarget));
      watch.setAttribute('aria-label', 'Watch ' + song.title);
    } else if (song.searchUrl) {
      watch = element('a', 'Search YouTube');
      watch.href = song.searchUrl;
      watch.target = '_blank';
      watch.rel = 'noopener';
      watch.setAttribute('aria-label', 'Search YouTube for ' + song.title);
    } else {
      watch = element('span', 'No video', 'muted');
    }
    const rankControls = element('div', '', 'result-rank');
    const details = element('div', '', 'chips result-discovery');
    details.id = 'explore-song-' + song.rank;
    details.hidden = true;
    const explore = action('›', () => {
      details.hidden = !details.hidden;
      explore.setAttribute('aria-expanded', String(!details.hidden));
      if (!details.hidden && !details.children.length) {
        details.append(...songExploreButtons(song));
      }
    });
    explore.className = 'song-chevron';
    explore.setAttribute('aria-label', 'Explore this song: ' + song.title);
    explore.setAttribute('aria-controls', details.id);
    explore.setAttribute('aria-expanded', 'false');
    rankControls.append(element('span', '#' + song.rank, 'rank'), explore);
    row.append(rankControls, labels, watch, details);
    return row;
  }));
  if (!results.length) $('songs').append(element('li', 'No songs match. Remove a filter or change your search.', 'muted'));
}

function render() {
  results = matchingSongs(catalog, state.filters, state.query);
  renderContext();
  renderChart();
  renderResults();
}

function status(message) {
  $('player-message').textContent = message;
  $('player-status').hidden = !message;
}

function updateTransport() {
  $('previous').disabled = playback.index <= 0;
  const nextSong = playback.queue[playback.index + 1];
  $('next').disabled = !nextSong;
  $('next').textContent = nextSong ? `Next: ${nextSong.title} ›` : 'Next ›';
  $('toggle').disabled = !playback.ready || playback.failed;
  $('toggle').textContent = playback.playing ? 'Ⅱ' : '▶';
  $('toggle').setAttribute('aria-label', playback.playing ? 'Pause video' : 'Play video');
}

function loadCurrentVideo() {
  const { id: videoId, start: startSeconds } = currentSong().video;
  playback.failed = false;
  playback.playing = false;
  status('');
  updateTransport();
  playback.player.loadVideoById({ videoId, startSeconds });
}

function preparePlayer() {
  if (playback.player) return;
  const initialize = () => {
    if (!currentSong() || playback.player) return;
    playback.player = new YT.Player('youtube', {
      playerVars: { playsinline: 1, origin: location.origin },
      events: {
        onReady(event) {
          if (event.target !== playback.player) return;
          event.target.getIframe().title = 'Countdown YouTube video player';
          playback.ready = true;
          loadCurrentVideo();
        },
        onStateChange(event) {
          if (event.target !== playback.player) return;
          playback.playing = event.data === YT.PlayerState.PLAYING;
          if (event.data === YT.PlayerState.ENDED && playback.autoAdvance && playback.index + 1 < playback.queue.length) {
            showSong(playback.index + 1);
            return;
          }
          if (playback.playing) status('');
          updateTransport();
        },
        onError(event) {
          if (event.target !== playback.player) return;
          playback.failed = true;
          playback.playing = false;
          updateTransport();
          status('This video could not play here.');
        }
      }
    });
  };
  if (window.YT?.Player) {
    initialize();
    return;
  }
  window.onYouTubeIframeAPIReady = initialize;
  if ($('youtube-api')) return;
  const script = element('script');
  script.id = 'youtube-api';
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => {
    if (currentSong()) status('The YouTube player could not load.');
    script.remove();
  };
  document.head.append(script);
}

function showSong(index, expand = false) {
  if (index < 0 || index >= playback.queue.length) return;
  const before = scroller().scrollTop;
  playback.index = index;
  const song = currentSong();
  $('now-song').textContent = `#${song.rank} · ${song.title}`;
  $('now-meta').textContent = [song.artist, song.primary].filter(Boolean).join(' · ');
  $('external').href = song.video.url;
  $('open-player').textContent = song.title;
  $('open-player').setAttribute('aria-label', `Open player for ${song.title}`);
  if (expand) $('queue-details').open = false;
  $('player-box').hidden = false;
  $('related').replaceChildren(...songExploreButtons(song));
  const upcoming = playback.queue.slice(index + 1, index + 6);
  $('queue').replaceChildren(...upcoming.map((queued, offset) => {
    const row = element('li');
    row.append(element('span', '#' + queued.rank, 'rank'),
      element('span', queued.title + ' · ' + queued.artist), action('Watch', () => {
        showSong(index + offset + 1);
        scroller().scrollTop = 0;
        $('now-song').focus({ preventScroll: true });
      }));
    return row;
  }));
  if (!upcoming.length) $('queue').append(element('li', 'End of this queue.', 'muted'));
  updateTransport();
  scroll[state.view] = before;
  document.body.classList.add('has-video');
  if (expand) {
    setView('watch', false);
    $('now-song').focus({ preventScroll: true });
  }
  if (playback.ready) loadCurrentVideo();
  else {
    status('');
    preparePlayer();
  }
}

function updatePlayerAccess() {
  $('player-box').inert = !desktop.matches && state.view !== 'watch';
}

function focusBrowse() {
  const target = browseTrigger;
  const fallback = state.view === 'results' ? $('play-results') : $('view-results');
  (target?.isConnected && state.view === 'results' ? target : fallback.disabled ? $('search') : fallback)
    .focus({ preventScroll: true });
}

function closePlayer() {
  const wasExpanded = state.view === 'watch';
  const player = playback.player;
  Object.assign(playback, { queue: [], index: -1, autoAdvance: false, player: null, ready: false, playing: false, failed: false });
  player?.destroy();
  $('player-box').replaceChildren(Object.assign(element('div'), { id: 'youtube' }));
  $('player-box').hidden = true;
  document.body.classList.remove('has-video');
  status('');
  if (wasExpanded) setView(browseView, false);
  focusBrowse();
}

function startSequence(song, trigger) {
  browseTrigger = trigger;
  scroll.watch = 0;
  playback.autoAdvance = !song;
  playback.queue = results.filter(result => result.video);
  showSong(song ? playback.queue.indexOf(song) : 0, true);
}

document.querySelectorAll('button[data-view]').forEach(button => button.addEventListener('click', () => {
  setView(button.dataset.view);
  const next = state.view === 'results' ? $('play-results') : $('view-results');
  (next.disabled ? $('search') : next).focus({ preventScroll: true });
}));
desktop.addEventListener('change', updatePlayerAccess);
$('back-to-browse').addEventListener('click', () => {
  setView(browseView);
  focusBrowse();
});
$('close-player').addEventListener('click', closePlayer);
$('close-mini').addEventListener('click', closePlayer);
$('open-player').addEventListener('click', () => {
  setView('watch');
  $('now-song').focus({ preventScroll: true });
});
$('search').addEventListener('input', event => {
  state.query = event.target.value.trim();
  if (loaded) render();
});
$('clear').addEventListener('click', () => {
  state.filters = {};
  state.query = '';
  $('search').value = '';
  render();
  $('search').focus();
});
$('more').addEventListener('click', () => {
  const firstNew = state.limit;
  state.limit += 12;
  renderChart(firstNew);
});
$('chart-sort').addEventListener('change', () => renderChart());
$('result-sort').addEventListener('change', event => {
  state.sort = event.target.value;
  renderResults();
});
$('play-results').addEventListener('click', event => startSequence(undefined, event.currentTarget));
$('previous').addEventListener('click', () => showSong(playback.index - 1));
$('next').addEventListener('click', () => showSong(playback.index + 1));
$('toggle').addEventListener('click', () => {
  if (playback.playing) playback.player.pauseVideo();
  else playback.player.playVideo();
});

async function load() {
  const names = ['cd2026', 'media-links', 'production-metadata', 'artist-attribution'];
  const source = await Promise.all(names.map(async name => {
    const response = await fetch(`../data/${name}.json`, { cache: "no-cache" });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return response.json();
  }));
  catalog = buildCatalog(...source);
  loaded = true;
  renderDimensions();
  render();
}

$('play-results').disabled = true;
load().catch(error => {
  $('count').textContent = 'Countdown data unavailable';
  $('bars').textContent = 'Serve the countdown over HTTP and check that the shared JSON files are in the countdown’s data folder.';
  console.error(error);
});
