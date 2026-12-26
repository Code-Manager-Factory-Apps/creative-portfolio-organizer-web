import { MAX_GROUP_PARTICIPANTS, createId, escapeHtml } from '../../shared/schema.js';
import { renderQrToSvg } from './qrCode.js';

const PEER_ID_KEY = 'folio_sync_peer_id_v1';
const PEER_NAME_KEY = 'folio_sync_peer_name_v1';
const ROOM_SESSION_KEY = 'folio_sync_room_code_v1';
const CHUNK_SIZE = 15000;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

function normalizeRoomCode(raw = '') {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

function getOrCreatePeerId() {
  try {
    const existing = sessionStorage.getItem(PEER_ID_KEY);
    if (existing) return existing;
    const id = createId('peer');
    sessionStorage.setItem(PEER_ID_KEY, id);
    return id;
  } catch {
    return createId('peer');
  }
}

function getOrCreatePeerName(peerId) {
  try {
    const existing = sessionStorage.getItem(PEER_NAME_KEY);
    if (existing) return existing;
    const suffix = peerId.slice(-4).toUpperCase();
    const label = `Studio Device ${suffix}`;
    sessionStorage.setItem(PEER_NAME_KEY, label);
    return label;
  } catch {
    return `Studio Device ${peerId.slice(-4).toUpperCase()}`;
  }
}

export function createP2PSync({ store, drawerEl, onNotify, onStatusChange } = {}) {
  const drawer = drawerEl || document.getElementById('sync-drawer-root');
  const localPeerId = getOrCreatePeerId();
  let localPeerName = getOrCreatePeerName(localPeerId);

  let roomCode = '';
  let channel = null;
  let storageHandler = null;
  let heartbeatTimer = null;
  let storeUnsub = null;
  let syncQueueTimer = null;

  // Map<peerId, { id, name, transport, lastSeen, connectedAt }>
  const peers = new Map();
  // Explicitly unpaired peer IDs in the current room
  const unpairedPeers = new Set();

  // Optional direct cross-device WebRTC state
  let rtcPc = null;
  let rtcDc = null;
  let rtcIncomingBuffers = new Map();
  let lastLocalSdp = '';

  function getParticipantCount() {
    return 1 + peers.size;
  }

  function getSyncStatus() {
    if (!roomCode) {
      return { state: 'offline', label: 'Local Only', roomCode: '', peerCount: 0, capacity: MAX_GROUP_PARTICIPANTS };
    }
    if (peers.size > 0) {
      return {
        state: 'connected',
        label: `Synced (${getParticipantCount()}/${MAX_GROUP_PARTICIPANTS})`,
        roomCode,
        peerCount: peers.size,
        capacity: MAX_GROUP_PARTICIPANTS,
      };
    }
    return {
      state: 'connecting',
      label: `Room ${roomCode}`,
      roomCode,
      peerCount: 0,
      capacity: MAX_GROUP_PARTICIPANTS,
    };
  }

  function emitStatus() {
    onStatusChange?.(getSyncStatus());
  }

  function getInviteUrl() {
    if (!roomCode) return '';
    return `${window.location.origin}${window.location.pathname}#join=${roomCode}`;
  }

  function sendBusMessage(msg) {
    if (!roomCode) return;
    const envelope = {
      ...msg,
      roomCode,
      fromId: localPeerId,
      fromName: localPeerName,
      ts: Date.now(),
      nonce: Math.random().toString(36).slice(2, 9),
    };

    if (channel) {
      try {
        channel.postMessage(envelope);
      } catch {
        // Ignore closed channel
      }
    }

    // Also mirror through localStorage event bus for cross-window / fallback reliability
    try {
      const key = `folio_p2p_bus_${roomCode}`;
      const serialized = JSON.stringify(envelope);
      if (serialized.length < 3_500_000) {
        localStorage.setItem(key, serialized);
      }
    } catch {
      // Ignore quota errors on large snapshots in storage fallback
    }

    // Mirror over open WebRTC DataChannel if paired across devices
    if (rtcDc && rtcDc.readyState === 'open') {
      sendChunkedRtc(envelope);
    }
  }

  function sendChunkedRtc(envelope) {
    if (!rtcDc || rtcDc.readyState !== 'open') return;
    const raw = JSON.stringify(envelope);
    const msgId = createId('msg');
    const total = Math.max(1, Math.ceil(raw.length / CHUNK_SIZE));
    for (let i = 0; i < total; i += 1) {
      const slice = raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      rtcDc.send(JSON.stringify({ __chunk: true, msgId, index: i, total, data: slice }));
    }
  }

  async function broadcastSnapshot(targetId = null) {
    if (!roomCode) return;
    const payload = await store.exportSyncPayload();
    sendBusMessage({
      type: 'SNAPSHOT',
      targetId,
      payload,
    });
  }

  function scheduleBroadcastSnapshot() {
    if (!roomCode) return;
    if (syncQueueTimer) window.clearTimeout(syncQueueTimer);
    syncQueueTimer = window.setTimeout(() => {
      syncQueueTimer = null;
      broadcastSnapshot().catch((err) => console.error('Sync broadcast failed:', err));
    }, 120);
  }

  const seenNonces = new Set();

  async function handleIncoming(msg, transport = 'p2p-local') {
    if (!msg || typeof msg !== 'object') return;
    if (msg.roomCode !== roomCode) return;
    if (msg.fromId === localPeerId) return;
    if (msg.targetId && msg.targetId !== localPeerId) return;
    if (msg.nonce) {
      if (seenNonces.has(msg.nonce)) return;
      seenNonces.add(msg.nonce);
      if (seenNonces.size > 400) {
        const first = seenNonces.values().next().value;
        seenNonces.delete(first);
      }
    }

    if (msg.type === 'UNPAIR') {
      if (peers.has(msg.fromId)) {
        const name = peers.get(msg.fromId).name;
        peers.delete(msg.fromId);
        unpairedPeers.add(msg.fromId);
        onNotify?.(`${name} unpaired from this shared folio.`, 'info');
        renderDrawer();
        emitStatus();
      }
      return;
    }

    if (msg.type === 'LEAVE') {
      if (peers.has(msg.fromId)) {
        peers.delete(msg.fromId);
        renderDrawer();
        emitStatus();
      }
      return;
    }

    if (msg.type === 'ROOM_FULL') {
      onNotify?.(`Room ${roomCode} has reached the ${MAX_GROUP_PARTICIPANTS}-participant group limit.`, 'error');
      return;
    }

    if (unpairedPeers.has(msg.fromId)) return;

    // Enforce 2-30 group capacity
    if (!peers.has(msg.fromId)) {
      if (getParticipantCount() >= MAX_GROUP_PARTICIPANTS) {
        sendBusMessage({ type: 'ROOM_FULL', targetId: msg.fromId });
        onNotify?.(`Group sync limit (${MAX_GROUP_PARTICIPANTS} participants) reached; declined extra device.`, 'info');
        return;
      }
      peers.set(msg.fromId, {
        id: msg.fromId,
        name: msg.fromName || 'Paired Device',
        transport,
        connectedAt: Date.now(),
        lastSeen: Date.now(),
      });
      onNotify?.(`Paired with ${msg.fromName || 'peer device'}.`, 'success');
      renderDrawer();
      emitStatus();
    } else {
      const existing = peers.get(msg.fromId);
      existing.name = msg.fromName || existing.name;
      existing.lastSeen = Date.now();
    }

    if (msg.type === 'HELLO') {
      sendBusMessage({ type: 'HELLO_ACK', targetId: msg.fromId });
      await broadcastSnapshot(msg.fromId);
    } else if (msg.type === 'HELLO_ACK') {
      await broadcastSnapshot(msg.fromId);
    } else if (msg.type === 'SNAPSHOT' && msg.payload) {
      await store.mergeSyncSnapshot(msg.payload);
    }
  }

  function attachStoreListener() {
    if (storeUnsub) return;
    storeUnsub = store.subscribe((_state, event) => {
      if (event?.fromSync) return;
      if (!roomCode) return;
      scheduleBroadcastSnapshot();
    });
  }

  function detachTransports() {
    if (heartbeatTimer) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (syncQueueTimer) {
      window.clearTimeout(syncQueueTimer);
      syncQueueTimer = null;
    }
    if (channel) {
      try { channel.close(); } catch {}
      channel = null;
    }
    if (storageHandler) {
      window.removeEventListener('storage', storageHandler);
      storageHandler = null;
    }
    if (rtcDc) {
      try { rtcDc.close(); } catch {}
      rtcDc = null;
    }
    if (rtcPc) {
      try { rtcPc.close(); } catch {}
      rtcPc = null;
    }
    lastLocalSdp = '';
  }

  function connectRoom(code, { announce = true } = {}) {
    const clean = normalizeRoomCode(code);
    if (!clean || clean.length < 4) {
      onNotify?.('Enter a valid room code (4–10 letters/numbers).', 'error');
      return false;
    }

    if (roomCode && roomCode !== clean) {
      sendBusMessage({ type: 'LEAVE' });
    }
    detachTransports();
    peers.clear();
    unpairedPeers.clear();
    seenNonces.clear();
    roomCode = clean;

    try {
      sessionStorage.setItem(ROOM_SESSION_KEY, roomCode);
    } catch {}

    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`folio_p2p_room_${roomCode}`);
      channel.onmessage = (event) => {
        handleIncoming(event.data, 'p2p-channel');
      };
    }

    const storageKey = `folio_p2p_bus_${roomCode}`;
    storageHandler = (event) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        handleIncoming(parsed, 'p2p-storage');
      } catch {}
    };
    window.addEventListener('storage', storageHandler);

    attachStoreListener();
    sendBusMessage({ type: 'HELLO' });

    heartbeatTimer = window.setInterval(() => {
      sendBusMessage({ type: 'HEARTBEAT' });
      const now = Date.now();
      let removed = false;
      for (const [id, info] of peers.entries()) {
        if (now - info.lastSeen > 45000) {
          peers.delete(id);
          removed = true;
        }
      }
      if (removed) {
        renderDrawer();
        emitStatus();
      }
    }, 8000);

    renderDrawer();
    emitStatus();
    if (announce) {
      onNotify?.(`Joined serverless sync room ${roomCode}.`, 'success');
    }
    return true;
  }

  function createRoom() {
    const code = generateRoomCode();
    connectRoom(code, { announce: true });
    return code;
  }

  function joinRoom(code) {
    const clean = normalizeRoomCode(code);
    if (!clean) {
      onNotify?.('Enter a room code to join.', 'error');
      return false;
    }
    return connectRoom(clean, { announce: true });
  }

  function leaveRoom() {
    if (roomCode) {
      sendBusMessage({ type: 'LEAVE' });
    }
    detachTransports();
    peers.clear();
    unpairedPeers.clear();
    roomCode = '';
    try {
      sessionStorage.removeItem(ROOM_SESSION_KEY);
    } catch {}
    renderDrawer();
    emitStatus();
    onNotify?.('Left shared sync room. Working locally.', 'info');
  }

  function unpairPeer(peerId) {
    if (!peerId) return;
    const target = peers.get(peerId);
    sendBusMessage({ type: 'UNPAIR', targetId: peerId });
    unpairedPeers.add(peerId);
    peers.delete(peerId);
    if (target?.transport === 'webrtc' && rtcPc) {
      try { rtcDc?.close(); } catch {}
      try { rtcPc.close(); } catch {}
      rtcDc = null;
      rtcPc = null;
    }
    renderDrawer();
    emitStatus();
    onNotify?.(`Unpaired ${target?.name || 'device'}.`, 'info');
  }

  // Cross-device WebRTC DataChannel (serverless manual/QR SDP exchange)
  function setupRtcDataChannel(dc) {
    rtcDc = dc;
    dc.onopen = () => {
      sendChunkedRtc({
        type: 'HELLO',
        roomCode,
        fromId: localPeerId,
        fromName: localPeerName,
        ts: Date.now(),
        nonce: Math.random().toString(36).slice(2, 9),
      });
    };
    dc.onmessage = (event) => {
      try {
        const pkt = JSON.parse(event.data);
        if (pkt.__chunk) {
          const entry = rtcIncomingBuffers.get(pkt.msgId) || { total: pkt.total, parts: new Array(pkt.total) };
          entry.parts[pkt.index] = pkt.data;
          rtcIncomingBuffers.set(pkt.msgId, entry);
          if (entry.parts.filter((p) => p !== undefined).length === entry.total) {
            rtcIncomingBuffers.delete(pkt.msgId);
            const full = JSON.parse(entry.parts.join(''));
            handleIncoming(full, 'webrtc');
          }
        } else {
          handleIncoming(pkt, 'webrtc');
        }
      } catch {}
    };
  }

  async function createWebRtcOffer() {
    if (typeof RTCPeerConnection === 'undefined') {
      onNotify?.('WebRTC is not supported in this browser.', 'error');
      return;
    }
    if (!roomCode) createRoom();
    if (rtcPc) {
      try { rtcPc.close(); } catch {}
    }
    rtcPc = new RTCPeerConnection({ iceServers: [] });
    setupRtcDataChannel(rtcPc.createDataChannel('folio-sync'));
    const offer = await rtcPc.createOffer();
    await rtcPc.setLocalDescription(offer);
    await new Promise((resolve) => {
      if (rtcPc.iceGatheringState === 'complete') resolve();
      else {
        const done = () => resolve();
        rtcPc.onicegatheringstatechange = () => {
          if (rtcPc?.iceGatheringState === 'complete') done();
        };
        window.setTimeout(done, 800);
      }
    });
    lastLocalSdp = JSON.stringify({ roomCode, sdp: rtcPc.localDescription });
    renderDrawer();
    onNotify?.('Offer code created. Share it with the other device.', 'success');
  }

  async function applyRemoteSignal(rawSignal) {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const parsed = JSON.parse(String(rawSignal || '').trim());
      if (parsed.roomCode && parsed.roomCode !== roomCode) {
        connectRoom(parsed.roomCode, { announce: false });
      }
      const desc = parsed.sdp || parsed;
      if (desc.type === 'offer') {
        if (rtcPc) {
          try { rtcPc.close(); } catch {}
        }
        rtcPc = new RTCPeerConnection({ iceServers: [] });
        rtcPc.ondatachannel = (event) => setupRtcDataChannel(event.channel);
        await rtcPc.setRemoteDescription(desc);
        const answer = await rtcPc.createAnswer();
        await rtcPc.setLocalDescription(answer);
        await new Promise((resolve) => {
          if (rtcPc.iceGatheringState === 'complete') resolve();
          else {
            rtcPc.onicegatheringstatechange = () => {
              if (rtcPc?.iceGatheringState === 'complete') resolve();
            };
            window.setTimeout(resolve, 800);
          }
        });
        lastLocalSdp = JSON.stringify({ roomCode, sdp: rtcPc.localDescription });
        renderDrawer();
        onNotify?.('Answer code created. Send it back to complete pairing.', 'success');
      } else if (desc.type === 'answer' && rtcPc) {
        await rtcPc.setRemoteDescription(desc);
        onNotify?.('Peer answer applied — connecting directly.', 'success');
      }
    } catch {
      onNotify?.('Invalid peer signal JSON.', 'error');
    }
  }

  function renderDrawer() {
    if (!drawer) return;

    const codeDisplay = drawer.querySelector('#sync-room-code-display');
    const qrBox = drawer.querySelector('#sync-qr-container');
    const pairedList = drawer.querySelector('#sync-paired-list');
    const webrtcSection = drawer.querySelector('#sync-webrtc-section');

    if (codeDisplay) {
      codeDisplay.textContent = roomCode || '------';
    }

    if (qrBox) {
      if (roomCode) {
        const inviteUrl = getInviteUrl();
        qrBox.innerHTML = `
          <div class="sync-qr-svg">${renderQrToSvg(inviteUrl, 176)}</div>
          <div class="sync-room-meta">
            <span class="sync-capacity-badge" id="sync-capacity-label">
              Group Capacity: ${getParticipantCount()} / ${MAX_GROUP_PARTICIPANTS} participants (supports 2–${MAX_GROUP_PARTICIPANTS} equal peers)
            </span>
            <div class="sync-room-actions">
              <button type="button" class="btn-secondary btn-sm" data-sync-copy-invite>Copy Invite Link</button>
              <button type="button" class="btn-secondary btn-sm" data-action="create-room">New Room</button>
              <button type="button" class="btn-secondary btn-sm" data-action="leave-room">Leave Room</button>
            </div>
          </div>
        `;
      } else {
        qrBox.innerHTML = `
          <p class="sync-section__hint">Create a serverless room to generate a room code &amp; QR for 2–${MAX_GROUP_PARTICIPANTS} equal devices.</p>
          <button type="button" class="btn-primary btn-sm" data-action="create-room">Create Shared Room</button>
        `;
      }
    }

    if (pairedList) {
      const items = [
        `
        <li class="sync-peer-item sync-peer-item--self">
          <div class="sync-peer-item__info">
            <strong>${escapeHtml(localPeerName)} (This Device)</strong>
            <span>Equal Peer · ${roomCode ? `Room ${escapeHtml(roomCode)}` : 'Local Only'}</span>
          </div>
          <span class="badge">You</span>
        </li>
        `,
      ];

      if (peers.size === 0) {
        items.push(`<li class="sync-paired-empty">No other paired devices yet. Share the room code or QR link to pair (up to ${MAX_GROUP_PARTICIPANTS} participants).</li>`);
      } else {
        for (const peer of peers.values()) {
          items.push(`
            <li class="sync-peer-item" data-peer-row="${escapeHtml(peer.id)}">
              <div class="sync-peer-item__info">
                <strong>${escapeHtml(peer.name)}</strong>
                <span>Equal Peer · Connected (${escapeHtml(peer.transport)})</span>
              </div>
              <button type="button" class="btn-secondary btn-sm" data-action="unpair" data-peer-id="${escapeHtml(peer.id)}">Unpair</button>
            </li>
          `);
        }
      }
      pairedList.innerHTML = items.join('');
    }

    if (webrtcSection) {
      webrtcSection.innerHTML = `
        <h3 class="sync-section__title">Direct Cross-Device Signal (WebRTC)</h3>
        <p class="sync-section__hint">Same-browser tabs sync instantly via room code above. For separate devices without a server, exchange direct SDP offer/answer codes below.</p>
        <div class="sync-webrtc-controls">
          <button type="button" class="btn-secondary btn-sm" data-webrtc-offer>Create Direct Offer</button>
          <textarea class="input-field sync-sdp-box" id="sync-sdp-local" rows="2" readonly placeholder="Local offer/answer code appears here">${escapeHtml(lastLocalSdp)}</textarea>
          <div class="sync-join-row">
            <input type="text" class="input-field input-field--compact" id="sync-sdp-remote" placeholder="Paste remote offer or answer JSON">
            <button type="button" class="btn-secondary btn-sm" data-webrtc-apply>Apply</button>
          </div>
        </div>
      `;
    }
  }

  function bindDrawerEvents() {
    if (!drawer || drawer.dataset.syncBound === 'true') return;
    drawer.dataset.syncBound = 'true';

    drawer.addEventListener('click', async (event) => {
      if (event.target.closest('[data-sync-close]') || event.target.closest('#sync-close-btn')) {
        closeDrawer();
        return;
      }
      if (event.target.closest('[data-sync-copy-invite]')) {
        const url = getInviteUrl();
        try {
          await navigator.clipboard.writeText(url);
          onNotify?.('Room invite link copied.', 'success');
        } catch {
          window.prompt('Copy invite link:', url);
        }
        return;
      }
      if (event.target.closest('[data-webrtc-offer]')) {
        await createWebRtcOffer();
        return;
      }
      if (event.target.closest('[data-webrtc-apply]')) {
        const raw = drawer.querySelector('#sync-sdp-remote')?.value;
        if (raw) await applyRemoteSignal(raw);
      }
    });
  }

  function openDrawer() {
    if (!drawer) return;
    bindDrawerEvents();
    // Auto-create a ready room code + QR when opening the drawer if not already in a room
    if (!roomCode) {
      const code = generateRoomCode();
      connectRoom(code, { announce: false });
    } else {
      renderDrawer();
    }
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  function handleJoinHash(code) {
    const clean = normalizeRoomCode(code);
    if (!clean) return false;
    return connectRoom(clean, { announce: true });
  }

  // Restore active room if reloaded within same session, or check #join=CODE
  bindDrawerEvents();
  const joinMatch = (window.location.hash || '').match(/^#join=([A-Za-z0-9-]+)$/);
  if (joinMatch && joinMatch[1]) {
    connectRoom(joinMatch[1], { announce: true });
  } else {
    try {
      const savedRoom = sessionStorage.getItem(ROOM_SESSION_KEY);
      if (savedRoom) connectRoom(savedRoom, { announce: false });
    } catch {}
  }

  window.addEventListener('beforeunload', () => {
    if (roomCode) sendBusMessage({ type: 'LEAVE' });
  });

  emitStatus();

  return {
    openDrawer,
    closeDrawer,
    createRoom,
    joinRoom,
    leaveRoom,
    unpairPeer,
    getSyncStatus,
    handleJoinHash,
  };
}
