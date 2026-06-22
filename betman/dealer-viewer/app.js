    const BASE = '/hls/';
    const STREAMS = ['bac01', 'bac02', 'bac03', 'bac05', 'bac06', 'bac07', 'bac08', 'bac09', 'dt01', 'mj01', 'nn01', 'sd01', 'sb01', '3k01', 'rol301'];

    // ── Custom Labels — edit these to rename each video cell ───
    // Format:  'stream-key': 'Your Label Name',
    const LABELS = {
      'bac01': 'BAC01',
      'bac02': 'BAC02',
      'bac03': 'BAC03',
      'bac05': 'BAC05',
      'bac06': 'BAC06',
      'bac07': 'BAC07',
      'bac08': 'BAC08',
      'bac09': 'BAC09',
      'dt01': 'DT01',
      'mj01': 'MJ01',
      'nn01': 'NN01',
      'sd01': 'SD01',
      'sb01': 'SB01',
      '3k01': '3K01',
      'rol301': 'RL01',
    };

    const hlsMap = {};
    const cellState = {}; // { paused, muted }
    let modalHls = null;
    let modalKey = null;
    let mediaRecorder = null, recChunks = [], recStart = null, recTimerInterval = null;
    let snapCount = 0, recCount = 0;

    // ── Recording format detection ─────────────────────────────
    // Priority: mp4 (broadest compatibility) → webm → ogg
    const REC_FORMATS = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4' },
      { mime: 'video/mp4;codecs=h264', ext: 'mp4', label: 'MP4' },
      { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM' },
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM' },
      { mime: 'video/webm', ext: 'webm', label: 'WebM' },
      { mime: 'video/ogg', ext: 'ogg', label: 'OGG' },
    ];

    function getSupportedRecFormat() {
      for (const fmt of REC_FORMATS) {
        try {
          if (MediaRecorder.isTypeSupported(fmt.mime)) return fmt;
        } catch (e) { }
      }
      return { mime: '', ext: 'webm', label: 'WebM' }; // last-resort fallback
    }

    const recFormat = getSupportedRecFormat();
    let netStatsInterval = null;
    let modalMuted = true; // modal video starts muted

    // ── SVG icons ──────────────────────────────────────────────
    const SVG_PLAY = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
    const SVG_PAUSE = `<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`;
    const SVG_MUTED = `<svg viewBox="0 0 24 24"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;
    const SVG_SOUND = `<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>`;

    // ── Build grid ─────────────────────────────────────────────
    const grid = document.getElementById('stream-grid');
    STREAMS.forEach((key, i) => {
      cellState[key] = { paused: false, muted: true };

      const cell = document.createElement('div');
      cell.className = 'stream-cell';
      cell.id = 'cell-' + key;
      cell.innerHTML = `
    <video id="vid-${key}" autoplay muted playsinline disablepictureinpicture controlsList="nofullscreen"></video>

    <!-- BETMAN cell loader -->
    <div class="cell-loader" id="cloader-${key}">
      <div class="cell-loader-scan"></div>
      <div class="cell-loader-corner tl"></div>
      <div class="cell-loader-corner tr"></div>
      <div class="cell-loader-corner bl"></div>
      <div class="cell-loader-corner br"></div>
      <div class="cell-loader-name">BETMAN</div>
      <div class="cell-loader-pct" id="cloader-pct-${key}">0<span>%</span></div>
      <div class="cell-loader-bar-track"><div class="cell-loader-bar-fill" id="cloader-fill-${key}"></div></div>
      <div class="cell-loader-status" id="cloader-status-${key}">CONNECTING...</div>
    </div>

    <!-- top-left: network badge -->
    <div class="cell-net" id="net-${key}">—</div>

    <!-- top-right: controls -->
    <div class="cell-controls">
      <div class="cell-btn" id="pause-btn-${key}" title="Pause/Resume" onclick="toggleCellPause(event,'${key}')">
        ${SVG_PAUSE}
      </div>
      <div class="cell-btn" id="mute-btn-${key}" title="Sound on/off" onclick="toggleCellMute(event,'${key}')">
        ${SVG_MUTED}
      </div>
      <div class="cell-btn" title="Open fullscreen" onclick="openModal('${key}')">
        <svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
      </div>
      <div class="cell-btn" title="View recordings" onclick="event.stopPropagation(); window.location.href='recordings.html?key=${key}'">
        <svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>
      </div>
    </div>

    <!-- error overlay -->
    <div class="cell-error" id="err-${key}">
      <div class="cell-error-icon">📡</div>
      <div class="cell-error-text" id="err-text-${key}">NO SIGNAL</div>
      <div class="cell-error-sub" id="err-sub-${key}">Stream unavailable</div>
      <div class="cell-error-retry" id="err-retry-${key}" onclick="startCell('${key}')">↺ RETRY</div>
    </div>

    <!-- paused overlay icon -->
    <div class="cell-pause-overlay" id="pauseov-${key}">
      <svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
    </div>


    <div class="cell-overlay" id="ov-${key}" onclick="startCell('${key}')">
      <div class="cell-play">${SVG_PLAY}</div>
      <div class="cell-num">${String(i + 1).padStart(2, '0')} / ${key}</div>
    </div>
    <div class="cell-label">
      <span class="cell-key" id="lbl-${key}" onclick="editLabel(event,'${key}')" title="Click to rename">${LABELS[key] || key}</span>
      <span class="cell-live"><div class="cell-live-badge" id="dot-${key}">LIVE</div></span>
    </div>`;
      cell.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (_modalJustClosed) return;
        if (e.target.closest('.cell-btn') || e.target.closest('.cell-overlay') || e.target.closest('.cell-key') || e.target.closest('.cell-error-retry')) return;
        openModal(key);
      });
      grid.appendChild(cell);
    });

    // ── HLS config (smooth low-latency) ────────────────────────
    function hlsConfig() {
      return {
        lowLatencyMode: true,
        enableWorker: true,
        backBufferLength: 30,
        maxBufferLength: 10,
        maxMaxBufferLength: 20,
        maxBufferSize: 20 * 1000 * 1000,
        maxBufferHole: 0.3,
        nudgeOffset: 0.1,
        nudgeMaxRetry: 3,
        startFragPrefetch: true,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 6,
        fragLoadingTimeOut: 8000,
        manifestLoadingTimeOut: 8000,
        levelLoadingTimeOut: 8000,
        fragLoadingMaxRetry: 4,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 4,
        autoStartLoad: true,
      };
    }


    // ── Toast notification system ──────────────────────────────
    const activeToasts = {};

    function showToast(id, title, msg, type = 'error') {
      // Remove existing toast with same id
      if (activeToasts[id]) {
        activeToasts[id].remove();
        delete activeToasts[id];
      }
      const container = document.getElementById('toast-container');
      const t = document.createElement('div');
      t.className = 'toast' + (type === 'resolve' ? ' resolving' : '');
      t.innerHTML = `
    <div class="toast-dot"></div>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      <div class="toast-msg">${msg}</div>
    </div>
    <div class="toast-close" onclick="dismissToast('${id}')">✕</div>`;
      container.appendChild(t);
      activeToasts[id] = t;
      // Auto-dismiss resolve toasts after 4s
      if (type === 'resolve') setTimeout(() => dismissToast(id), 4000);
    }

    function dismissToast(id) {
      if (activeToasts[id]) { activeToasts[id].remove(); delete activeToasts[id]; }
    }

    function showCellError(key, type, sub) {
      const cell = document.getElementById('cell-' + key);
      const errEl = document.getElementById('err-' + key);
      cell.classList.add('errored');
      errEl.classList.add('visible');
      document.getElementById('dot-' + key).classList.remove('on');
      // Set icon and message based on error type
      const icons = { notfound: '🚫', network: '📡', media: '⚠', stalled: '⏳' };
      const texts = { notfound: 'NOT FOUND', network: 'NO SIGNAL', media: 'STREAM ERROR', stalled: 'STALLED' };
      errEl.querySelector('.cell-error-icon').textContent = icons[type] || '⚠';
      document.getElementById('err-text-' + key).textContent = texts[type] || 'ERROR';
      document.getElementById('err-sub-' + key).textContent = sub || '';
      showToast('stream-' + key, texts[type] || 'STREAM ERROR', (LABELS[key] || key) + (sub ? ' — ' + sub : ''));
    }

    function clearCellError(key) {
      const cell = document.getElementById('cell-' + key);
      const errEl = document.getElementById('err-' + key);
      const wasErrored = cell.classList.contains('errored');
      cell.classList.remove('errored');
      errEl.classList.remove('visible');
      if (wasErrored) {
        showToast('stream-' + key, 'STREAM RESTORED', key + ' — back online', 'resolve');
      }
      dismissToast('stream-' + key);
    }

    // Traffic tracking: rolling window of {bytes, ts} per cell
    const cellTraffic = {};
    const TRAFFIC_WINDOW_MS = 3000;

    function recordBytes(key, bytes) {
      if (!cellTraffic[key]) cellTraffic[key] = [];
      const now = Date.now();
      cellTraffic[key].push({ bytes, ts: now });
      cellTraffic[key] = cellTraffic[key].filter(e => now - e.ts <= TRAFFIC_WINDOW_MS);
    }

    function getTrafficRate(key) {
      const entries = cellTraffic[key];
      if (!entries || entries.length < 1) return 0;
      const now = Date.now();
      const recent = entries.filter(e => now - e.ts <= TRAFFIC_WINDOW_MS);
      if (!recent.length) return 0;
      const totalBytes = recent.reduce((s, e) => s + e.bytes, 0);
      const windowSec = Math.max(1, (now - recent[0].ts) / 1000);
      return totalBytes / windowSec;
    }

    function formatTraffic(bps) {
      if (!bps) return '—';
      if (bps >= 1024 * 1024) return (bps / (1024 * 1024)).toFixed(1) + ' MB/s';
      if (bps >= 1024) return Math.round(bps / 1024) + ' KB/s';
      return Math.round(bps) + ' B/s';
    }

    // ── Per-cell HLS + network stats ───────────────────────────
    function startCell(key) {
      const video = document.getElementById('vid-' + key);
      const url = BASE + key + '.m3u8';
      if (hlsMap[key]) { hlsMap[key].destroy(); delete hlsMap[key]; }
      video.classList.add('loading');

      // Show BETMAN loader
      const cl = document.getElementById('cloader-' + key);
      cl.classList.remove('hidden');
      cl.querySelector('.cell-loader-status').textContent = 'CONNECTING...';
      startCellLoaderPct(key);

      if (Hls.isSupported()) {
        const h = new Hls(hlsConfig());
        h.loadSource(url);
        h.attachMedia(video);

        h.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play();
          video.classList.remove('loading');
          document.getElementById('ov-' + key).classList.add('hidden');
          document.getElementById('dot-' + key).classList.add('on');
          document.getElementById('cell-' + key).classList.add('active');
          completeCellLoaderPct(key);
          setTimeout(() => {
            document.getElementById('cloader-' + key).classList.add('hidden');
          }, 300);
          cellState[key].paused = false;
          clearCellError(key);
          updatePauseUI(key);
        });

        // Real bytes downloaded per fragment → KB/s badge
        h.on(Hls.Events.FRAG_LOADED, (_, data) => {
          const bytes = (data.frag.stats && data.frag.stats.total) ? data.frag.stats.total
            : (data.networkDetails && data.networkDetails.response && data.networkDetails.total)
              ? data.networkDetails.total : 0;
          if (bytes > 0) recordBytes(key, bytes);
          const netEl = document.getElementById('net-' + key);
          netEl.textContent = formatTraffic(getTrafficRate(key));
          netEl.classList.remove('stalled');
        });

        let retryCount = 0;
        const MAX_RETRIES = 5;
        h.on(Hls.Events.ERROR, (_, data) => {
          const netEl = document.getElementById('net-' + key);
          if (data.fatal) {
            netEl.textContent = 'ERR';
            netEl.classList.add('stalled');

            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              const isNotFound = data.response && (data.response.code === 404 || data.response.code === 403);
              retryCount++;

              if (isNotFound) {
                // 404/403 — stream doesn't exist
                showCellError(key, 'notfound', 'Stream not found on server');
                document.getElementById('err-retry-' + key).textContent = '↺ RETRY';
                document.getElementById('cloader-' + key).classList.add('hidden');
              } else if (retryCount <= MAX_RETRIES) {
                // Network error — auto retry with countdown
                const delay = Math.min(3000 * retryCount, 15000);
                const secs = Math.round(delay / 1000);
                showCellError(key, 'network', 'Retrying in ' + secs + 's (' + retryCount + '/' + MAX_RETRIES + ')');
                // Countdown display
                let remaining = secs;
                const countInterval = setInterval(() => {
                  remaining--;
                  const subEl = document.getElementById('err-sub-' + key);
                  if (subEl && remaining > 0) subEl.textContent = 'Retrying in ' + remaining + 's (' + retryCount + '/' + MAX_RETRIES + ')';
                  else clearInterval(countInterval);
                }, 1000);
                const cl = document.getElementById('cloader-' + key);
                cl.classList.remove('hidden');
                cl.querySelector('.cell-loader-status').textContent = 'RETRYING...';
                setTimeout(() => {
                  clearInterval(countInterval);
                  if (hlsMap[key]) h.startLoad();
                }, delay);
              } else {
                // Max retries hit
                showCellError(key, 'network', 'Max retries reached — click to retry');
                document.getElementById('err-retry-' + key).textContent = '↺ RETRY';
                document.getElementById('cloader-' + key).classList.add('hidden');
              }

            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              showCellError(key, 'media', 'Recovering...');
              h.recoverMediaError();
            }
          }
        });

        hlsMap[key] = h;
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        video.play();
        video.classList.remove('loading');
        document.getElementById('ov-' + key).classList.add('hidden');
        document.getElementById('dot-' + key).classList.add('on');
        document.getElementById('cloader-' + key).classList.add('hidden');
      }
    }

    function stopCell(key) {
      if (hlsMap[key]) { hlsMap[key].destroy(); delete hlsMap[key]; }
      const video = document.getElementById('vid-' + key);
      video.pause(); video.src = '';
      video.classList.remove('loading');
      document.getElementById('ov-' + key).classList.remove('hidden');
      document.getElementById('dot-' + key).classList.remove('on');
      document.getElementById('cell-' + key).classList.remove('active');
      document.getElementById('net-' + key).textContent = '—';
      document.getElementById('cloader-' + key).classList.add('hidden');
      clearCellError(key);
      dismissToast('stream-' + key);
      cellState[key].paused = false;
      document.getElementById('pauseov-' + key).classList.remove('visible');
    }

    // ── Toggle pause per cell ──────────────────────────────────
    function toggleCellPause(e, key) {
      e.stopPropagation();
      if (!hlsMap[key]) return; // not playing
      const video = document.getElementById('vid-' + key);
      const state = cellState[key];
      if (state.paused) {
        video.play();
        state.paused = false;
      } else {
        video.pause();
        state.paused = true;
      }
      updatePauseUI(key);
    }

    function updatePauseUI(key) {
      const state = cellState[key];
      const btn = document.getElementById('pause-btn-' + key);
      const ov = document.getElementById('pauseov-' + key);
      btn.innerHTML = state.paused ? SVG_PLAY : SVG_PAUSE;
      btn.classList.toggle('paused-btn', state.paused);
      ov.classList.toggle('visible', state.paused);
    }

    // ── Toggle mute per cell ───────────────────────────────────
    function toggleCellMute(e, key) {
      e.stopPropagation();
      const video = document.getElementById('vid-' + key);
      const state = cellState[key];
      state.muted = !state.muted;
      video.muted = state.muted;
      const btn = document.getElementById('mute-btn-' + key);
      btn.innerHTML = state.muted ? SVG_MUTED : SVG_SOUND;
      btn.classList.toggle('muted-btn', state.muted);
    }

    function playAll() { STREAMS.forEach(startCell); }
    function stopAll() { STREAMS.forEach(stopCell); }
    function refreshAll() {
      STREAMS.forEach(key => {
        const h = hlsMap[key];
        const video = document.getElementById('vid-' + key);
        if (h && video && !cellState[key].paused) {
          // Jump to live edge without full reconnect
          try {
            if (h.liveSyncPosition) {
              video.currentTime = h.liveSyncPosition;
            }
            h.stopLoad();
            h.startLoad(-1); // -1 = start from live edge
          } catch (e) {
            startCell(key); // fallback: full restart
          }
        } else if (!h) {
          // Stream was stopped or errored — do nothing (don't auto-start)
        }
      });
    }

    // Auto-start all streams on page load
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(playAll, 300);
      // Show detected recording format on the RECORD button
      const recBtn = document.getElementById('modal-rec-btn');
      if (recBtn) recBtn.title = `Record video — format: ${recFormat.label} (.${recFormat.ext})`;
    });

    // ── GPU Saver: freeze/resume other grid streams ────────────
    // Tracks which streams were actively playing before modal opened
    const _gpuFrozenKeys = [];

    function freezeOtherStreams(activeKey) {
      _gpuFrozenKeys.length = 0;
      STREAMS.forEach(k => {
        if (k === activeKey) return; // skip the one being opened
        const h = hlsMap[k];
        const video = document.getElementById('vid-' + k);
        if (h && video && !cellState[k].paused) {
          // Suspend HLS loading and pause decode — zero GPU cost
          try { h.stopLoad(); } catch (e) { }
          video.pause();
          _gpuFrozenKeys.push(k);
        }
      });
    }

    function resumeFrozenStreams() {
      _gpuFrozenKeys.forEach(k => {
        const h = hlsMap[k];
        const video = document.getElementById('vid-' + k);
        if (h && video) {
          try {
            h.startLoad(-1); // resume from live edge
            video.play().catch(() => { });
          } catch (e) {
            startCell(k); // fallback full restart
          }
        }
      });
      _gpuFrozenKeys.length = 0;
    }

    // ── Modal ──────────────────────────────────────────────────
    function openModal(key) {
      modalKey = key;
      document.getElementById('modal-title').textContent = 'FULLSCREEN — ' + (customLabels[key] || LABELS[key] || key);
      document.getElementById('modal').classList.add('open');

      // ── Freeze all other grid streams to save GPU/VGA resources
      freezeOtherStreams(key);

      const modalVideo = document.getElementById('modal-video');
      const wrap = document.getElementById('modal-video-wrap');
      const gridVideo = document.getElementById('vid-' + key);
      const gridHls = hlsMap[key];

      function populateQuality(hls) {
        const sel = document.getElementById('modal-quality-select');
        sel.innerHTML = '<option value="-1">AUTO</option>';
        hls.levels.forEach((lvl, i) => {
          const qualNames = ['LOW', 'MED', 'HIGH', 'HD', 'FHD'];
          let label;
          if (lvl.height) { label = lvl.height + 'p'; }
          else if (lvl.bitrate) { const k = Math.round(lvl.bitrate / 1000); label = k >= 1000 ? (k / 1000).toFixed(1) + ' Mbps' : k + ' kbps'; }
          else { label = qualNames[i] || ('Quality ' + (i + 1)); }
          const opt = document.createElement('option');
          opt.value = i; opt.textContent = label;
          sel.appendChild(opt);
        });
        sel.value = '-1';
      }

      function attachModalError(hls) {
        hls.on(Hls.Events.FRAG_LOADING, () => { wrap.classList.add('buffering'); });
        hls.on(Hls.Events.FRAG_BUFFERED, () => { wrap.classList.remove('buffering'); document.getElementById('modal-error-bar').classList.remove('visible'); });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            const bar = document.getElementById('modal-error-bar');
            const msg = document.getElementById('modal-error-msg');
            bar.classList.add('visible');
            if (data.response && data.response.code === 404) msg.textContent = '🚫 Stream not found (404)';
            else if (data.type === Hls.ErrorTypes.NETWORK_ERROR) msg.textContent = '📡 Network error — stream may be offline';
            else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { msg.textContent = '⚠ Media error — recovering'; hls.recoverMediaError(); }
            else msg.textContent = '⚠ Stream error — ' + (data.details || 'unknown');
          }
        });
      }

      if (gridHls && gridVideo) {
        // ── Reuse grid HLS: detach from grid, attach to modal (1 connection only) ──
        if (modalHls && modalHls !== gridHls) { modalHls.destroy(); }
        modalHls = gridHls;
        delete hlsMap[key]; // modal owns it now

        // Pause grid video
        gridVideo.pause();
        gridVideo.src = '';

        // Attach to modal video
        modalHls.detachMedia();
        modalVideo.muted = false;
        modalVideo.controls = true;
        modalVideo.classList.remove('loading');
        wrap.classList.remove('buffering');
        modalHls.attachMedia(modalVideo);
        modalVideo.play().catch(() => { });

        populateQuality(modalHls);
        attachModalError(modalHls);
        // Track traffic for the modal net bar
        modalHls.on(Hls.Events.FRAG_LOADED, (_, data) => {
          const bytes = (data.frag.stats && data.frag.stats.total) ? data.frag.stats.total
            : (data.networkDetails && data.networkDetails.total) ? data.networkDetails.total : 0;
          if (bytes > 0) recordBytes('__modal__', bytes);
        });
        startNetStats();

      } else {
        // ── No grid stream — start fresh ──
        if (modalHls) { modalHls.destroy(); modalHls = null; }
        const url = BASE + key + '.m3u8';
        modalVideo.classList.add('loading');
        modalVideo.controls = true;
        modalVideo.muted = false;

        if (Hls.isSupported()) {
          modalHls = new Hls(hlsConfig());
          modalHls.loadSource(url);
          modalHls.attachMedia(modalVideo);
          modalHls.on(Hls.Events.MANIFEST_PARSED, () => {
            modalVideo.play().catch(() => { });
            modalVideo.classList.remove('loading');
            wrap.classList.remove('buffering');
            populateQuality(modalHls);
          });
          // Track traffic for the modal net bar
          modalHls.on(Hls.Events.FRAG_LOADED, (_, data) => {
            const bytes = (data.frag.stats && data.frag.stats.total) ? data.frag.stats.total
              : (data.networkDetails && data.networkDetails.total) ? data.networkDetails.total : 0;
            if (bytes > 0) recordBytes('__modal__', bytes);
          });
          attachModalError(modalHls);
          startNetStats();
        } else if (modalVideo.canPlayType('application/vnd.apple.mpegurl')) {
          modalVideo.src = BASE + key + '.m3u8';
          modalVideo.play().catch(() => { });
          modalVideo.classList.remove('loading');
          startNetStats();
        }
      }

      modalMuted = false;
      updateModalMuteBtn();
      document.getElementById('modal-volume').value = 1;
    }

    function setModalLevel(val) {
      if (!modalHls) return;
      modalHls.currentLevel = parseInt(val);
      modalHls.loadLevel = parseInt(val);
    }

    function prevStream() {
      if (!modalKey) return;
      const idx = STREAMS.indexOf(modalKey);
      const prevKey = STREAMS[(idx - 1 + STREAMS.length) % STREAMS.length];
      // Close without resuming frozen — openModal will re-freeze for new stream
      _gpuFrozenKeys.length = 0;
      closeModal();
      setTimeout(() => openModal(prevKey), 50);
    }

    function nextStream() {
      if (!modalKey) return;
      const idx = STREAMS.indexOf(modalKey);
      const nextKey = STREAMS[(idx + 1) % STREAMS.length];
      // Close without resuming frozen — openModal will re-freeze for new stream
      _gpuFrozenKeys.length = 0;
      closeModal();
      setTimeout(() => openModal(nextKey), 50);
    }

    function closeModal() {
      const key = modalKey;
      document.getElementById('modal').classList.remove('open');
      const modalVideo = document.getElementById('modal-video');
      modalVideo.controls = false;

      if (modalHls && key) {
        const gridVideo = document.getElementById('vid-' + key);
        if (gridVideo && document.getElementById('cell-' + key)) {
          // Hand stream back to grid cell
          modalHls.detachMedia();
          gridVideo.muted = true;
          modalHls.attachMedia(gridVideo);
          gridVideo.play().catch(() => { });
          hlsMap[key] = modalHls; // grid owns it again
          modalHls = null;
        } else {
          modalHls.destroy();
          modalHls = null;
        }
      } else if (modalHls) {
        modalHls.destroy();
        modalHls = null;
      }

      modalVideo.pause();
      modalVideo.src = '';

      // ── Resume all frozen grid streams (GPU back to normal)
      resumeFrozenStreams();

      // Reset pause and dealer view state
      modalPaused = false;
      dealerView = false;
      const pauseBtn = document.getElementById('modal-pause-btn');
      if (pauseBtn) { pauseBtn.classList.remove('paused'); pauseBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg> PAUSE'; }
      const dealerBtn = document.getElementById('modal-dealer-btn');
      if (dealerBtn) { dealerBtn.classList.remove('active'); }
      document.getElementById('modal-video-wrap').classList.remove('dealer-view');
      if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
      stopNetStats();
      delete cellTraffic['__modal__']; // clear stale traffic data for next open
      document.getElementById('modal-error-bar').classList.remove('visible');
      const sel = document.getElementById('modal-quality-select');
      sel.innerHTML = '<option value="-1">AUTO</option>';
      sel.value = '-1';
      modalKey = null;
    }

    function refreshModal() {
      if (!modalKey) return;
      const video = document.getElementById('modal-video');
      const wrap = document.getElementById('modal-video-wrap');

      if (!modalHls) { openModal(modalKey); return; }

      // Save current state
      const wasMuted = video.muted;
      const volume = video.volume;

      try {
        // Soft refresh — jump to live edge and resume without reconnecting
        modalHls.stopLoad();
        modalHls.startLoad(-1); // -1 = live edge
        // Force seek to live edge
        if (modalHls.liveSyncPosition) {
          video.currentTime = modalHls.liveSyncPosition;
        }
        video.play().catch(() => { });
        wrap.classList.remove('buffering');
      } catch (e) {
        // Hard refresh fallback — full reconnect but restore audio state
        const key = modalKey;
        if (modalHls) { modalHls.destroy(); modalHls = null; }
        video.classList.add('loading');
        const url = BASE + key + '.m3u8';

        modalHls = new Hls(hlsConfig());
        modalHls.loadSource(url);
        modalHls.attachMedia(video);
        modalHls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.muted = wasMuted;
          video.volume = volume;
          video.play();
          video.classList.remove('loading');
          wrap.classList.remove('buffering');
        });
        modalHls.on(Hls.Events.FRAG_LOADING, () => { wrap.classList.add('buffering'); });
        modalHls.on(Hls.Events.FRAG_BUFFERED, () => { wrap.classList.remove('buffering'); });
      }
    }

    // ── Modal volume / mute ────────────────────────────────────
    function setModalVolume(val) {
      const video = document.getElementById('modal-video');
      video.volume = parseFloat(val);
      if (parseFloat(val) === 0) {
        modalMuted = true; video.muted = true;
      } else {
        modalMuted = false; video.muted = false;
      }
      updateModalMuteBtn();
    }

    // ── Modal Pause ────────────────────────────────────────────
    let modalPaused = false;
    function toggleModalPause() {
      const video = document.getElementById('modal-video');
      const btn = document.getElementById('modal-pause-btn');
      const icon = document.getElementById('modal-pause-icon');
      modalPaused = !modalPaused;
      if (modalPaused) {
        video.pause();
        btn.classList.add('paused');
        btn.innerHTML = '<svg id="modal-pause-icon" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg> RESUME';
      } else {
        video.play();
        btn.classList.remove('paused');
        btn.innerHTML = '<svg id="modal-pause-icon" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg> PAUSE';
      }
    }

    // ── Dealer View (zoom into dealer area) ───────────────────
    let dealerView = false;
    function toggleDealerView() {
      const wrap = document.getElementById('modal-video-wrap');
      const btn = document.getElementById('modal-dealer-btn');
      dealerView = !dealerView;
      wrap.classList.toggle('dealer-view', dealerView);
      btn.classList.toggle('active', dealerView);
      btn.querySelector('svg').parentNode.lastChild.textContent = dealerView ? ' FULL' : ' DEALER';
    }

    function toggleModalMute() {
      const video = document.getElementById('modal-video');
      modalMuted = !modalMuted;
      video.muted = modalMuted;
      updateModalMuteBtn();
    }

    function updateModalMuteBtn() {
      const btn = document.getElementById('modal-mute-btn');
      const icon = document.getElementById('modal-mute-icon');
      if (modalMuted) {
        icon.innerHTML = `<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>`;
        btn.innerHTML = `${icon.outerHTML} UNMUTE`;
        btn.classList.add('btn-danger');
      } else {
        icon.innerHTML = `<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>`;
        btn.innerHTML = `${icon.outerHTML} MUTE`;
        btn.classList.remove('btn-danger');
      }
    }

    // ── Network stats (modal) ──────────────────────────────────
    function startNetStats() {
      stopNetStats();
      netStatsInterval = setInterval(updateNetStats, 800);
    }
    function stopNetStats() {
      clearInterval(netStatsInterval);
      netStatsInterval = null;
    }
    function updateNetStats() {
      if (!modalHls) return;
      const video = document.getElementById('modal-video');
      const stats = modalHls.stats || {};

      const rate = getTrafficRate('__modal__');
      const rateEl = document.getElementById('net-bitrate');
      rateEl.textContent = formatTraffic(rate);
      rateEl.className = rate > 50 * 1024 ? 'net-good' : (rate > 0 ? 'net-bad' : '');

      // buffer ahead
      let bufAhead = 0;
      try {
        if (video.buffered.length) {
          bufAhead = video.buffered.end(video.buffered.length - 1) - video.currentTime;
        }
      } catch (e) { }
      document.getElementById('net-buffer').textContent = bufAhead.toFixed(1) + 's';

      // dropped frames
      const quality = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
      document.getElementById('net-dropped').textContent = quality ? quality.droppedVideoFrames : '—';

      // level
      const lvl = modalHls.currentLevel;
      const levels = modalHls.levels || [];
      if (lvl >= 0 && levels[lvl]) {
        const l = levels[lvl];
        let levelText;
        if (l.height) {
          levelText = l.height + 'p';
        } else if (l.bitrate) {
          const kbps = Math.round(l.bitrate / 1000);
          levelText = kbps >= 1000 ? (kbps / 1000).toFixed(1) + 'M' : kbps + 'k';
        } else {
          const names = ['LOW', 'MED', 'HIGH', 'HD', 'FHD'];
          levelText = names[lvl] || ('L' + lvl);
        }
        document.getElementById('net-level').textContent = levelText;
      } else {
        document.getElementById('net-level').textContent = '—';
      }

      // latency (live only)
      try {
        const lat = modalHls.latency;
        document.getElementById('net-latency').textContent = lat != null ? lat.toFixed(2) + 's' : '—';
      } catch (e) {
        document.getElementById('net-latency').textContent = '—';
      }
    }

    // ── Snapshot ───────────────────────────────────────────────
    function takeSnapshot() {
      const video = document.getElementById('modal-video');
      if (!video.videoWidth) { alert('No video.'); return; }
      const canvas = document.getElementById('snap-canvas');
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      const url = canvas.toDataURL('image/png');
      snapCount++;
      const strip = document.getElementById('snap-strip');
      const thumb = document.createElement('div');
      thumb.className = 'snap-thumb';
      thumb.title = modalKey + ' — ' + new Date().toLocaleTimeString();
      thumb.innerHTML = `<img src="${url}" alt="snap">`;
      thumb.onclick = () => { const a = document.createElement('a'); a.href = url; a.download = `snap-${modalKey}-${snapCount}.png`; a.click(); };
      strip.appendChild(thumb);
      const a = document.createElement('a');
      a.href = url; a.download = `snap-${modalKey}-${snapCount}.png`; a.click();
    }

    // ── Record ─────────────────────────────────────────────────
    function toggleRecord() {
      const btn = document.getElementById('modal-rec-btn');
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
        clearInterval(recTimerInterval);
        document.getElementById('rec-time').style.display = 'none';
        document.getElementById('rec-fmt-badge').style.display = 'none';
        btn.classList.remove('btn-danger');
        btn.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg> RECORD`;
        return;
      }
      const video = document.getElementById('modal-video');
      try {
        const stream = video.captureStream ? video.captureStream() : video.mozCaptureStream();
        recChunks = [];
        const options = recFormat.mime ? { mimeType: recFormat.mime } : {};
        mediaRecorder = new MediaRecorder(stream, options);
        mediaRecorder.ondataavailable = e => { if (e.data.size > 0) recChunks.push(e.data); };
        mediaRecorder.onstop = () => {
          recCount++;
          const blobType = recFormat.mime || 'video/webm';
          const blob = new Blob(recChunks, { type: blobType });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `rec-${modalKey}-${recCount}.${recFormat.ext}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        };
        mediaRecorder.start(100);
        recStart = Date.now();
        document.getElementById('rec-fmt-badge').textContent = recFormat.label;
        document.getElementById('rec-fmt-badge').style.display = '';
        document.getElementById('rec-time').style.display = '';
        recTimerInterval = setInterval(() => {
          const s = Math.floor((Date.now() - recStart) / 1000);
          document.getElementById('rec-time').textContent =
            String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
        }, 1000);
        btn.classList.add('btn-danger');
        btn.innerHTML = `<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12"/></svg> STOP REC`;
      } catch (e) { alert('Recording failed: ' + e.message); }
    }

    function goFullscreen() {
      const el = document.documentElement;
      (el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen).call(el);
    }

    function toggleModalFullscreen() {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const el = document.documentElement;
        (el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen).call(el);
      }
    }

    function togglePageFullscreen() {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const el = document.documentElement;
        (el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen).call(el);
      }
    }

    // Update button icons when fullscreen state changes
    document.addEventListener('fullscreenchange', updateFsBtn);
    document.addEventListener('webkitfullscreenchange', updateFsBtn);
    function updateFsBtn() {
      const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);

      // Page fullscreen button (header)
      const pageBtn = document.getElementById('page-fs-btn');
      if (pageBtn) {
        pageBtn.innerHTML = isFs
          ? '<svg viewBox="0 0 24 24"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg> EXIT FS'
          : '<svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg> FULLSCREEN';
      }

      // Modal fullscreen button
      const modalFsBtn = document.getElementById('modal-fs-btn');
      if (modalFsBtn) {
        modalFsBtn.innerHTML = isFs
          ? '<svg viewBox="0 0 24 24"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg> EXIT FS'
          : '<svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg> FULLSCREEN';
      }
    }

    function exitNativeFullscreen() {
      if (document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement) {
        (document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen).call(document);
      }
    }

    // Double-click modal video to close — preventDefault stops browser fullscreen trigger
    let _modalJustClosed = false;
    ['modal-video', 'modal-video-wrap'].forEach(id => {
      document.getElementById(id).addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        _modalJustClosed = true;
        closeModal();
        setTimeout(() => { _modalJustClosed = false; }, 400);
      });
    });

    // Single click on video wrap to exit dealer view
    document.getElementById('modal-video-wrap').addEventListener('click', (e) => {
      if (dealerView) {
        e.stopPropagation();
        toggleDealerView();
      }
    });

    // ── Mouse wheel zoom + drag-to-pan on modal video ──────────
    (function () {
      const wrap = document.getElementById('modal-video-wrap');
      const video = document.getElementById('modal-video');
      const badge = document.getElementById('zoom-badge');

      let zoom = 1;
      let panX = 0;
      let panY = 0;
      const MIN_ZOOM = 1;
      const MAX_ZOOM = 8;
      const STEP = 0.15;

      let badgeTimer = null;

      function showBadge() {
        badge.textContent = zoom.toFixed(1) + '×';
        badge.classList.add('visible');
        clearTimeout(badgeTimer);
        if (zoom <= 1) {
          badgeTimer = setTimeout(() => badge.classList.remove('visible'), 800);
        }
      }

      function applyTransform() {
        video.style.transform = `scale(${zoom}) translate(${panX / zoom}px, ${panY / zoom}px)`;
        if (zoom > 1) {
          wrap.classList.add('zoomed');
        } else {
          wrap.classList.remove('zoomed');
          panX = 0;
          panY = 0;
          video.style.transform = '';
        }
        showBadge();
      }

      // Mouse wheel to zoom, centered on cursor position
      wrap.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = video.getBoundingClientRect();

        // Cursor position relative to video center
        const cx = e.clientX - (rect.left + rect.width / 2);
        const cy = e.clientY - (rect.top + rect.height / 2);

        const delta = e.deltaY < 0 ? STEP : -STEP;
        const prevZoom = zoom;
        zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom + delta));

        if (zoom !== prevZoom) {
          // Shift pan so zoom feels anchored to the cursor
          const zoomRatio = zoom / prevZoom;
          panX = cx - (cx - panX) * zoomRatio;
          panY = cy - (cy - panY) * zoomRatio;
          applyTransform();
        }
      }, { passive: false });

      // Drag to pan when zoomed
      let dragging = false;
      let dragStartX = 0, dragStartY = 0;
      let dragPanX = 0, dragPanY = 0;

      wrap.addEventListener('mousedown', (e) => {
        if (zoom <= 1) return;
        if (e.button !== 0) return;
        dragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragPanX = panX;
        dragPanY = panY;
        wrap.classList.add('dragging');
        e.preventDefault();
      });

      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        panX = dragPanX + (e.clientX - dragStartX);
        panY = dragPanY + (e.clientY - dragStartY);
        video.style.transform = `scale(${zoom}) translate(${panX / zoom}px, ${panY / zoom}px)`;
      });

      window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        wrap.classList.remove('dragging');
      });

      // Double-click to reset zoom
      wrap.addEventListener('dblclick', (e) => {
        if (zoom > 1) {
          e.preventDefault();
          e.stopPropagation();
          zoom = 1;
          panX = 0;
          panY = 0;
          applyTransform();
          return;
        }
        // zoom is 1 — let the normal dblclick-to-close handler fire
      }, true);

      // Reset zoom when modal closes
      const _origClose = window.closeModal;
      window.closeModal = function () {
        zoom = 1; panX = 0; panY = 0;
        video.style.transform = '';
        wrap.classList.remove('zoomed', 'dragging');
        badge.classList.remove('visible');
        if (_origClose) _origClose();
      };
    })();


    // ── Editable stream labels ─────────────────────────────────
    // ── Custom labels (localStorage overrides LABELS map) ──────
    const savedLabels = JSON.parse(localStorage.getItem('betman_labels') || '{}');
    const customLabels = { ...savedLabels };

    // Apply saved labels to DOM after cells are built
    document.addEventListener('DOMContentLoaded', () => {
      Object.entries(customLabels).forEach(([key, val]) => {
        const el = document.getElementById('lbl-' + key);
        if (el) el.textContent = val;
      });
    });

    function editLabel(e, key) {
      e.stopPropagation();
      const lbl = document.getElementById('lbl-' + key);
      const current = customLabels[key] || LABELS[key] || key;
      const input = document.createElement('input');
      input.className = 'cell-name-input';
      input.value = current;
      input.maxLength = 30;
      lbl.replaceWith(input);
      input.focus();
      input.select();

      function save() {
        const val = input.value.trim() || LABELS[key] || key;
        customLabels[key] = val;
        localStorage.setItem('betman_labels', JSON.stringify(customLabels));
        const span = document.createElement('span');
        span.className = 'cell-key';
        span.id = 'lbl-' + key;
        span.textContent = val;
        span.onclick = (ev) => editLabel(ev, key);
        input.replaceWith(span);
      }

      input.addEventListener('blur', save);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { input.blur(); }
        if (e.key === 'Escape') { input.value = customLabels[key] || LABELS[key] || key; input.blur(); }
        e.stopPropagation();
      });
    }

    // ── Cell loader percentage animators ──────────────────────
    const cellLoaderTimers = {};

    function startCellLoaderPct(key) {
      stopCellLoaderPct(key);
      const pctEl = document.getElementById('cloader-pct-' + key);
      const fillEl = document.getElementById('cloader-fill-' + key);
      const statEl = document.getElementById('cloader-status-' + key);
      if (!pctEl) return;

      let pct = 0;
      // Fake progress: fast to ~80%, then crawl waiting for stream
      const targets = [
        { to: 30, delay: 40 },
        { to: 60, delay: 60 },
        { to: 85, delay: 80 },
        { to: 95, delay: 100 },
      ];
      let step = 0;

      function setVal(v) {
        pct = Math.min(99, v);
        pctEl.innerHTML = pct + '<span>%</span>';
        fillEl.style.width = pct + '%';
        if (pct < 30) statEl.textContent = 'CONNECTING...';
        else if (pct < 60) statEl.textContent = 'LOADING...';
        else if (pct < 85) statEl.textContent = 'BUFFERING...';
        else statEl.textContent = 'READY...';
      }

      function advance() {
        if (step >= targets.length) return;
        const { to, delay } = targets[step++];
        cellLoaderTimers[key] = setTimeout(() => {
          setVal(to);
          advance();
        }, delay + Math.random() * 80);
      }

      setVal(0);
      advance();
    }

    function completeCellLoaderPct(key) {
      stopCellLoaderPct(key);
      const pctEl = document.getElementById('cloader-pct-' + key);
      const fillEl = document.getElementById('cloader-fill-' + key);
      const statEl = document.getElementById('cloader-status-' + key);
      if (!pctEl) return;
      pctEl.innerHTML = '100<span>%</span>';
      if (fillEl) fillEl.style.width = '100%';
      if (statEl) statEl.textContent = 'READY';
    }

    function stopCellLoaderPct(key) {
      if (cellLoaderTimers[key]) {
        clearTimeout(cellLoaderTimers[key]);
        delete cellLoaderTimers[key];
      }
    }

    // ── Cell loader percentage animators ──────────────────────

    (function () {
      const loader = document.getElementById('betman-loader');
      const fill = document.getElementById('loader-fill');
      const pctEl = document.getElementById('loader-pct');
      const msgEl = document.getElementById('loader-msg');

      const steps = [
        { pct: 30, msg: 'BOOTING...' },
        { pct: 60, msg: 'LOADING...' },
        { pct: 85, msg: 'BUILDING...' },
        { pct: 100, msg: 'READY' },
      ];

      let idx = 0;
      function advance() {
        if (idx >= steps.length) return;
        const s = steps[idx++];
        fill.style.width = s.pct + '%';
        pctEl.textContent = s.pct + '%';
        msgEl.textContent = s.msg;
        if (idx < steps.length) {
          setTimeout(advance, 80 + Math.random() * 60);
        } else {
          setTimeout(() => {
            loader.classList.add('fade-out');
            setTimeout(() => { loader.style.display = 'none'; }, 300);
          }, 150);
        }
      }

      // Start as soon as DOM is interactive
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(advance, 50));
      } else {
        setTimeout(advance, 50);
      }
    })();


    let refreshInterval = 0;
    let refreshTimer = null;
    let refreshCountdown = 0;
    let refreshTick = null;

    function setRefresh(val) {
      refreshInterval = parseInt(val);
      clearInterval(refreshTimer);
      clearInterval(refreshTick);
      refreshTimer = null;
      refreshTick = null;

      const cd = document.getElementById('refresh-countdown');
      if (refreshInterval === 0) {
        cd.textContent = '—';
        cd.classList.add('off');
        return;
      }

      refreshCountdown = refreshInterval;
      cd.classList.remove('off');

      function tick() {
        cd.textContent = refreshCountdown > 59
          ? Math.floor(refreshCountdown / 60) + 'm' + (refreshCountdown % 60 ? (refreshCountdown % 60) + 's' : '')
          : refreshCountdown + 's';
        if (refreshCountdown <= 0) {
          refreshCountdown = refreshInterval;
          // Restart all active streams
          STREAMS.forEach(key => {
            if (hlsMap[key]) startCell(key);
          });
        }
        refreshCountdown--;
      }

      tick();
      refreshTick = setInterval(tick, 1000);
    }


    function skipIntro() {
      var intro = document.getElementById('intro');
      if (!intro) return;
      intro.classList.add('hide');
      setTimeout(function () { if (intro.parentNode) intro.parentNode.removeChild(intro); }, 900);
    }

    // Animate 0->100% then auto-open grid
    var pctEl = document.getElementById('intro-pct');
    var barEl = document.getElementById('intro-bar');
    var duration = 2000;
    var start = Date.now();
    var introTimer = setInterval(function () {
      var elapsed = Date.now() - start;
      var pct = Math.min(100, Math.floor((elapsed / duration) * 100));
      if (pctEl) pctEl.textContent = pct + '%';
      if (barEl) barEl.style.width = pct + '%';
      if (pct >= 100) {
        clearInterval(introTimer);
        setTimeout(skipIntro, 200);
      }
    }, 20);
