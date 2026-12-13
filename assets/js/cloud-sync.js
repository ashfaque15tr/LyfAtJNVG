/**
 * JNV Gauriganj Alumni Platform - Global Cloud Synchronization Engine
 * Dual-Layer Architecture:
 * 1. Primary Permanent Cloud Database: Firebase Realtime Database (persistent forever, full photos & history)
 * 2. Instant Real-Time Push Layer: ntfy.sh SSE + Polling + Persistent Offline Outbox Queue
 * Synchronizes across Mobile App (Android/iOS) and Web Portal (jnvgfamily.in):
 * - Memory Wall Posts (New, Edits, Photos, Likes, Comments, Deletions)
 * - New Alumni Registrations, Profile Claims, Profile Edits, Role Updates & Deletions
 * - Gurujan / Faculty Messages, Photos, Tributes & Enrollment
 * - 4th Annual Meet RSVPs, Cultural Acts, Schedule, Donations, Helpdesk & Suggestions
 * - Confidential End-to-End Private Chat Messaging & Audit Logs
 */

const AlumniCloudSync = (() => {
  const SYNC_VERSION = 'v1';
  const FIREBASE_DB_URL = 'https://jnvgfamily-a154e-default-rtdb.asia-southeast1.firebasedatabase.app/jnvg_v1';
  const FIREBASE_WEB_API_KEY = 'AIzaSyBREW8sMOwU5KhEuQ7CW2XwR6IgODzaLMg';
  const FIREBASE_AUTH_BASE = 'https://identitytoolkit.googleapis.com/v1';
  if (typeof window !== 'undefined') window.JNVG_FIREBASE_WEB_API_KEY = FIREBASE_WEB_API_KEY;
  const BASE_URL = 'https://ntfy.sh';
  const FEED_TOPIC = `jnvg_feed_${SYNC_VERSION}`;
  const REG_TOPIC = `jnvg_reg_${SYNC_VERSION}`;
  const ACTIVITY_TOPIC = `jnvg_activity_${SYNC_VERSION}`;
  const OUTBOX_STORAGE_KEY = 'jnvg_cloud_outbox_v1';

  function sanitizeTopic(nameOrEmail) {
    if (!nameOrEmail) return 'anon';
    return 'jnvg_dm_' + String(nameOrEmail).toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 48);
  }

  function fbKey(str) {
    return String(str || ('k_' + Date.now())).replace(/[.#$\[\]\/]/g, '_').slice(0, 120);
  }

  function normalizeComments(comments) {
    if (!comments) return [];
    if (Array.isArray(comments)) return comments.filter(Boolean);
    if (typeof comments === 'object') return Object.values(comments).filter(Boolean);
    return [];
  }

  let feedEventSource = null;
  let chatEventSource = null;
  let adminAliasChatEventSource = null;
  let regEventSource = null;
  let activityEventSource = null;
  let pollIntervalTimer = null;
  let isFlushingOutbox = false;

  let lastFullSyncAt = 0;
  const SYNC_COOLDOWN_MS = 90000; // 90s cooldown prevents tab-switch lag
  const BG_POLL_MS = 180000; // 3-minute background poll keeps site fast

  function getFirebaseAuthQuery() {
    try {
      const token = (typeof window !== 'undefined' && window.JNVG_FIREBASE_ID_TOKEN) ||
        (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('JNVG_FIREBASE_ID_TOKEN')) ||
        (typeof localStorage !== 'undefined' && localStorage.getItem('JNVG_FIREBASE_ID_TOKEN')) || '';
      return token ? `auth=${encodeURIComponent(token)}` : '';
    } catch (e) { return ''; }
  }

  function saveFirebaseSession(data) {
    try {
      if (!data || !data.idToken) return;
      if (typeof window !== 'undefined') window.JNVG_FIREBASE_ID_TOKEN = data.idToken;
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('JNVG_FIREBASE_ID_TOKEN', data.idToken);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('JNVG_FIREBASE_ID_TOKEN', data.idToken);
        if (data.refreshToken) localStorage.setItem('JNVG_FIREBASE_REFRESH_TOKEN', data.refreshToken);
        if (data.localId) localStorage.setItem('JNVG_FIREBASE_UID', data.localId);
      }
    } catch (e) {}
  }

  async function firebaseSignUp(email, password) {
    try {
      const res = await fetch(`${FIREBASE_AUTH_BASE}/accounts:signUp?key=${FIREBASE_WEB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      const data = await res.json();
      if (res.ok && data.idToken) {
        saveFirebaseSession(data);
        return { success: true, data };
      }
      return { success: false, error: (data.error && data.error.message) || 'SIGNUP_FAILED' };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async function firebaseSignIn(email, password) {
    try {
      const res = await fetch(`${FIREBASE_AUTH_BASE}/accounts:signInWithPassword?key=${FIREBASE_WEB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      const data = await res.json();
      if (res.ok && data.idToken) {
        saveFirebaseSession(data);
        return { success: true, data };
      }
      return { success: false, error: (data.error && data.error.message) || 'SIGNIN_FAILED' };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async function firebaseSendEmailVerification() {
    try {
      const idToken = (typeof window !== 'undefined' && window.JNVG_FIREBASE_ID_TOKEN) ||
        (typeof localStorage !== 'undefined' && localStorage.getItem('JNVG_FIREBASE_ID_TOKEN')) || '';
      if (!idToken) return false;
      const res = await fetch(`${FIREBASE_AUTH_BASE}/accounts:sendOobCode?key=${FIREBASE_WEB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'VERIFY_EMAIL', idToken })
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  async function firebaseSendPasswordReset(email) {
    try {
      const res = await fetch(`${FIREBASE_AUTH_BASE}/accounts:sendOobCode?key=${FIREBASE_WEB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email })
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  async function firebaseRefreshIdToken() {
    try {
      const refreshToken = typeof localStorage !== 'undefined' ? localStorage.getItem('JNVG_FIREBASE_REFRESH_TOKEN') : '';
      if (!refreshToken) return false;
      const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE_WEB_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`
      });
      const data = await res.json();
      if (res.ok && data.id_token) {
        saveFirebaseSession({ idToken: data.id_token, refreshToken: data.refresh_token, localId: data.user_id });
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  function maskPhoneForCloud(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 4) return 'Protected';
    return `+91 ******${digits.slice(-4)}`;
  }

  function sanitizeForCloud(data, maxLen = 120000) {
    if (!data || typeof data !== 'object') return data;
    const clean = Array.isArray(data) ? [] : {};
    for (const k in data) {
      const lowerK = k.toLowerCase();
      if (lowerK === 'password' || lowerK === 'passwordhash' || lowerK === 'passwordsalt' || lowerK === 'otp' || lowerK === 'otpcode') {
        continue; // NEVER send passwords or OTPs to cloud
      }
      const val = data[k];
      if (lowerK === 'phone' && typeof val === 'string' && val.trim()) {
        clean[k] = maskPhoneForCloud(val);
      } else if (typeof val === 'string') {
        clean[k] = val.length > maxLen ? null : val;
      } else if (typeof val === 'object' && val !== null) {
        clean[k] = sanitizeForCloud(val, maxLen);
      } else {
        clean[k] = val;
      }
    }
    return clean;
  }

  // Persistent Outbox Queue for both Firebase & ntfy
  function getOutbox() {
    try {
      if (typeof localStorage === 'undefined') return [];
      return JSON.parse(localStorage.getItem(OUTBOX_STORAGE_KEY) || '[]');
    } catch (e) {
      return [];
    }
  }

  function saveOutbox(queue) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue.slice(-50)));
      }
    } catch (e) {}
  }

  function enqueueOutbox(entry) {
    const queue = getOutbox();
    const id = 'ob-' + Date.now() + '-' + Math.floor(Math.random() * 100000);
    queue.push({ id, ...entry, createdAt: Date.now() });
    saveOutbox(queue);
    return id;
  }

  function removeFromOutbox(id) {
    saveOutbox(getOutbox().filter(item => item.id !== id));
  }

  async function sendFirebaseRaw(path, method, body) {
    let authQ = getFirebaseAuthQuery();
    let sep = authQ ? `?${authQ}` : '';
    let res = await fetch(`${FIREBASE_DB_URL}/${path}.json${sep}`, {
      method: method || 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: body
    });
    if (res.status === 401 && await firebaseRefreshIdToken()) {
      authQ = getFirebaseAuthQuery();
      sep = authQ ? `?${authQ}` : '';
      res = await fetch(`${FIREBASE_DB_URL}/${path}.json${sep}`, {
        method: method || 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: body
      });
    }
    return res.ok;
  }

  async function sendNtfyRaw(topic, eventType, body) {
    const res = await fetch(`${BASE_URL}/${topic}`, {
      method: 'POST',
      headers: {
        'Title': `JNVG ${eventType}`,
        'Priority': 'default'
      },
      body: body
    });
    return res.ok;
  }

  async function flushOutbox() {
    if (isFlushingOutbox) return;
    const queue = getOutbox();
    if (!queue.length) return;
    isFlushingOutbox = true;
    try {
      for (const item of queue) {
        try {
          let ok = false;
          if (item.target === 'firebase') {
            ok = await sendFirebaseRaw(item.path, item.method, item.body);
          } else {
            ok = await sendNtfyRaw(item.topic, item.eventType, item.body);
          }
          if (ok) removeFromOutbox(item.id);
        } catch (err) {
          break;
        }
      }
    } finally {
      isFlushingOutbox = false;
    }
  }

  async function fbWrite(path, data, method = 'PUT') {
    try {
      const clean = sanitizeForCloud(data, 900000);
      const body = JSON.stringify(clean);
      const outboxId = enqueueOutbox({ target: 'firebase', path, method, body });
      const ok = await sendFirebaseRaw(path, method, body);
      if (ok) removeFromOutbox(outboxId);
      return ok;
    } catch (err) {
      console.warn(`[CloudSync] Firebase write queued (${path}):`, err.message);
      return false;
    }
  }

  async function fbRead(path, extraQuery = '') {
    try {
      let authQ = getFirebaseAuthQuery();
      const parts = [];
      if (extraQuery) parts.push(extraQuery);
      if (authQ) parts.push(authQ);
      else parts.push(`t=${Date.now()}`);
      let qs = parts.length ? `?${parts.join('&')}` : '';
      let res = await fetch(`${FIREBASE_DB_URL}/${path}.json${qs}`);
      if (res.status === 401 && await firebaseRefreshIdToken()) {
        authQ = getFirebaseAuthQuery();
        const retryParts = [];
        if (extraQuery) retryParts.push(extraQuery);
        if (authQ) retryParts.push(authQ);
        qs = retryParts.length ? `?${retryParts.join('&')}` : '';
        res = await fetch(`${FIREBASE_DB_URL}/${path}.json${qs}`);
      }
      if (res.status === 401) {
        if (typeof window !== 'undefined') window._jnvgCloudAuthExpired = true;
        return null;
      }
      if (typeof window !== 'undefined') window._jnvgCloudAuthExpired = false;
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      return null;
    }
  }

  async function publishEvent(topic, eventType, payload) {
    try {
      const cleanPayload = sanitizeForCloud(payload, 350000);
      const body = JSON.stringify({
        type: eventType,
        source: 'jnvg_platform',
        timestamp: Date.now(),
        payload: cleanPayload
      });

      const outboxId = enqueueOutbox({ target: 'ntfy', topic, eventType, body });
      const ok = await sendNtfyRaw(topic, eventType, body);
      if (ok) removeFromOutbox(outboxId);
      return ok;
    } catch (err) {
      console.warn(`[CloudSync] ntfy publish queued (${topic}/${eventType}):`, err.message);
      return false;
    }
  }

  async function parseNtfyItem(item) {
    if (!item || item.event !== 'message') return null;
    try {
      if (item.message && item.message.startsWith('{')) {
        const data = JSON.parse(item.message);
        return { id: item.id, time: item.time, ...data };
      } else if (item.attachment && item.attachment.url) {
        const attRes = await fetch(item.attachment.url);
        if (attRes.ok) {
          const data = await attRes.json();
          return { id: item.id, time: item.time, ...data };
        }
      }
    } catch (e) {}
    return null;
  }

  async function pollTopic(topic, since = 'all') {
    try {
      const url = `${BASE_URL}/${topic}/json?poll=1&since=${encodeURIComponent(since)}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const text = await res.text();
      const events = [];
      const lines = text.trim().split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          const parsed = await parseNtfyItem(item);
          if (parsed) events.push(parsed);
        } catch (e) {}
      }
      return events;
    } catch (err) {
      return [];
    }
  }

  // ==========================================
  // 1. MEMORY WALL FEED SYNCHRONIZATION
  // ==========================================

  function applyFeedEvent(evt) {
    if (typeof AppState === 'undefined' || !AppState.feedPosts) return false;
    let hasChanges = false;

    if ((evt.type === 'NEW_FEED_POST' || evt.type === 'UPDATE_FEED_POST') && evt.payload && evt.payload.id) {
      const post = { ...evt.payload, comments: normalizeComments(evt.payload.comments) };
      if (post.deleted) {
        const delIdx = AppState.feedPosts.findIndex(p => String(p.id) === String(post.id));
        if (delIdx !== -1) {
          AppState.feedPosts.splice(delIdx, 1);
          return true;
        }
        return false;
      }

      const existingIdx = AppState.feedPosts.findIndex(p => String(p.id) === String(post.id));
      if (existingIdx === -1) {
        AppState.feedPosts.unshift(post);
        hasChanges = true;
      } else {
        const existing = AppState.feedPosts[existingIdx];
        const incomingTs = evt.timestamp || post.updatedAt || 0;
        const existingTs = existing.updatedAt || 0;
        const existingComments = normalizeComments(existing.comments);
        const mergedComments = [...existingComments];
        post.comments.forEach(c => {
          if (!mergedComments.some(x => (c.id && x.id === c.id) || (x.author === c.author && x.text === c.text))) {
            mergedComments.push(c);
          }
        });
        const maxLikes = Math.max(existing.likes || 0, post.likes || 0);
        const contentChanged = (post.content && post.content !== existing.content) || (post.text && post.text !== existing.text);
        const imageChanged = post.image && post.image !== existing.image;
        const photoChanged = post.authorPhoto && post.authorPhoto !== existing.authorPhoto;
        const metaChanged = maxLikes !== (existing.likes || 0) || mergedComments.length !== existingComments.length;

        if ((incomingTs >= existingTs && (contentChanged || imageChanged || photoChanged || evt.type === 'UPDATE_FEED_POST')) || metaChanged) {
          AppState.feedPosts[existingIdx] = {
            ...existing,
            ...post,
            image: post.image || existing.image || null,
            authorPhoto: post.authorPhoto || existing.authorPhoto || null,
            likes: maxLikes,
            comments: mergedComments,
            updatedAt: Math.max(incomingTs, existingTs)
          };
          hasChanges = true;
        }
      }

      if (post.isTeacher && Array.isArray(AppState.teachers) && post.author) {
        const tMatch = AppState.teachers.find(t =>
          (t.name && t.name.toLowerCase() === post.author.toLowerCase()) ||
          (post.teacherId && String(t.id) === String(post.teacherId))
        );
        if (tMatch && post.content && post.id && String(post.id).startsWith('feed-gurujan-')) {
          const cleanMsg = String(post.content).replace(/^"|"$/g, '');
          if (tMatch.message !== cleanMsg) {
            tMatch.message = cleanMsg;
            hasChanges = true;
          }
        }
      }
    } else if (evt.type === 'FEED_POST_PHOTO' && evt.payload && evt.payload.postId && evt.payload.image) {
      const target = AppState.feedPosts.find(p => String(p.id) === String(evt.payload.postId));
      if (target && target.image !== evt.payload.image) {
        target.image = evt.payload.image;
        hasChanges = true;
      }
    } else if (evt.type === 'FEED_POST_AUTHOR_PHOTO' && evt.payload && evt.payload.postId && evt.payload.authorPhoto) {
      const target = AppState.feedPosts.find(p => String(p.id) === String(evt.payload.postId));
      if (target && target.authorPhoto !== evt.payload.authorPhoto) {
        target.authorPhoto = evt.payload.authorPhoto;
        hasChanges = true;
      }
    } else if (evt.type === 'LIKE_FEED_POST' && evt.payload && evt.payload.postId) {
      const target = AppState.feedPosts.find(p => String(p.id) === String(evt.payload.postId));
      if (target) {
        const nextLikes = Math.max(target.likes || 0, evt.payload.likes || 0);
        if (nextLikes > (target.likes || 0)) {
          target.likes = nextLikes;
          hasChanges = true;
        }
      }
    } else if (evt.type === 'COMMENT_FEED_POST' && evt.payload && evt.payload.postId && evt.payload.comment) {
      const target = AppState.feedPosts.find(p => String(p.id) === String(evt.payload.postId));
      if (target) {
        if (!Array.isArray(target.comments)) target.comments = normalizeComments(target.comments);
        const c = evt.payload.comment;
        const already = target.comments.some(x => (c.id && x.id === c.id) || (x.author === c.author && x.text === c.text));
        if (!already) {
          target.comments.push(c);
          hasChanges = true;
        }
      }
    } else if (evt.type === 'DELETE_FEED_POST' && evt.payload && evt.payload.postId) {
      const targetId = String(evt.payload.postId);
      const idx = AppState.feedPosts.findIndex(p => String(p.id) === targetId);
      if (idx !== -1) {
        AppState.feedPosts.splice(idx, 1);
        hasChanges = true;
      }
    }

    return hasChanges;
  }

  async function broadcastFeedPost(post) {
    const stampedPost = { ...post, updatedAt: Date.now() };
    const fbPromise = fbWrite(`feed/${fbKey(post.id)}`, stampedPost, 'PUT');

    const hasLargeImage = post && typeof post.image === 'string' && post.image.length > 2500;
    const hasLargeAuthorPhoto = post && typeof post.authorPhoto === 'string' && post.authorPhoto.length > 2500;
    const basePost = {
      ...stampedPost,
      image: hasLargeImage ? null : post.image,
      authorPhoto: hasLargeAuthorPhoto ? null : post.authorPhoto
    };
    const ok = await publishEvent(FEED_TOPIC, 'NEW_FEED_POST', basePost);
    if (hasLargeImage) await publishEvent(FEED_TOPIC, 'FEED_POST_PHOTO', { postId: post.id, image: post.image });
    if (hasLargeAuthorPhoto) await publishEvent(FEED_TOPIC, 'FEED_POST_AUTHOR_PHOTO', { postId: post.id, authorPhoto: post.authorPhoto });
    await fbPromise;
    return ok;
  }

  async function broadcastFeedLike(postId, likes) {
    const fbPromise = fbWrite(`feed/${fbKey(postId)}`, { id: postId, likes, updatedAt: Date.now() }, 'PATCH');
    const ok = await publishEvent(FEED_TOPIC, 'LIKE_FEED_POST', { postId, likes });
    await fbPromise;
    return ok;
  }

  async function broadcastFeedComment(postId, comment) {
    const fbPromise = fbWrite(`feed/${fbKey(postId)}/comments/${fbKey(comment.id)}`, comment, 'PUT');
    const ok = await publishEvent(FEED_TOPIC, 'COMMENT_FEED_POST', { postId, comment });
    await fbPromise;
    return ok;
  }

  async function broadcastDeleteFeedPost(postId) {
    const fbPromise = fbWrite(`feed/${fbKey(postId)}`, { id: postId, deleted: true, deletedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(FEED_TOPIC, 'DELETE_FEED_POST', { postId });
    await fbPromise;
    return ok;
  }

  async function syncFeed() {
    if (typeof AppState === 'undefined' || !AppState.feedPosts) return;
    let hasChanges = false;

    const [fbPosts, ntfyEvents] = await Promise.all([
      fbRead('feed'),
      pollTopic(FEED_TOPIC, 'all')
    ]);

    if (fbPosts && typeof fbPosts === 'object') {
      const sorted = Object.values(fbPosts)
        .filter(Boolean)
        .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
      sorted.forEach(post => {
        if (post && post.id && applyFeedEvent({ type: 'NEW_FEED_POST', timestamp: post.updatedAt || 0, payload: post })) {
          hasChanges = true;
        }
      });
    }

    ntfyEvents.forEach(evt => {
      if (applyFeedEvent(evt)) hasChanges = true;
    });

    if (hasChanges) {
      if (typeof saveAppData === 'function') saveAppData();
      if (typeof renderFeed === 'function') renderFeed();
      if (typeof renderTeachers === 'function') renderTeachers();
      console.log("[CloudSync] Feed successfully synchronized across devices.");
    }
  }

  function startFeedStream() {
    try {
      if (feedEventSource) feedEventSource.close();
      if (typeof EventSource !== 'undefined') {
        feedEventSource = new EventSource(`${BASE_URL}/${FEED_TOPIC}/sse`);
        feedEventSource.onmessage = async (e) => {
          try {
            const item = JSON.parse(e.data);
            const data = await parseNtfyItem(item);
            if (!data) return;
            if (applyFeedEvent(data)) {
              if (typeof saveAppData === 'function') saveAppData();
              if (typeof renderFeed === 'function') renderFeed();
              if (typeof renderTeachers === 'function') renderTeachers();
              if (data.type === 'NEW_FEED_POST' && data.payload && typeof showToast === 'function') {
                showToast(`🔔 New memory posted by ${data.payload.author}`);
              }
            }
          } catch (err) {}
        };
      }
    } catch (e) {}
  }

  // ==========================================
  // 2. REGISTRATIONS, PROFILE CLAIMS, ROLES & FACULTY SYNC
  // ==========================================

  function processRegistrationPayload(u, isApproved = true) {
    if (!u || !u.name || (!u.email && !u.phone)) return false;
    let changed = false;
    const allUsers = (typeof getAllUsers === 'function') ? getAllUsers() : [];
    const cleanEmail = (u.email || '').trim().toLowerCase();
    const cleanPhone = String(u.phone || '').replace(/\D/g, '').slice(-10);
    const uBatch = parseInt(u.batch, 10) || 2025;
    const isTeacher = u.role === 'teacher' || u.isTeacher || u.profession === 'Faculty';

    let existingUser = allUsers.find(x =>
      (cleanEmail && (x.email || '').toLowerCase() === cleanEmail) ||
      (cleanPhone && cleanPhone.length === 10 && (x.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone)
    );

    if (!existingUser) {
      existingUser = {
        id: u.id || `usr-reg-${Date.now()}`,
        email: cleanEmail,
        phone: u.phone,
        requiresPasswordSetup: true,
        name: u.name.trim(),
        batch: uBatch,
        house: u.house || 'Aravali',
        role: isApproved ? (isTeacher ? 'teacher' : (u.role || 'member')) : (isTeacher ? 'unverified_teacher' : 'unverified'),
        roleTitle: isApproved ? (isTeacher ? 'Revered Faculty Member' : (u.roleTitle || 'Verified Alumnus')) : 'Pending Admin Approval',
        status: isApproved ? 'approved' : 'pending',
        city: u.city || 'India',
        profession: u.profession || (isTeacher ? 'Faculty' : 'Alumnus'),
        domain: u.domain || (isTeacher ? 'Academics' : 'General'),
        photo: u.photo || null,
        bio: u.bio || '',
        claimedDirectoryId: u.claimedDirectoryId || null,
        claimedTeacherId: u.claimedTeacherId || null,
        joinedDate: u.joinedDate || new Date().toLocaleDateString('en-IN')
      };
      allUsers.push(existingUser);
      changed = true;
    } else {
      if (isApproved && existingUser.status !== 'approved') {
        existingUser.status = 'approved';
        if (existingUser.role === 'unverified') existingUser.role = 'member';
        if (existingUser.role === 'unverified_teacher') existingUser.role = 'teacher';
        changed = true;
      }
      if (u.name && u.name.trim() !== existingUser.name) { existingUser.name = u.name.trim(); changed = true; }
      if (u.house && u.house !== existingUser.house) { existingUser.house = u.house; changed = true; }
      if (u.city && u.city !== existingUser.city) { existingUser.city = u.city; changed = true; }
      if (u.profession && u.profession !== existingUser.profession) { existingUser.profession = u.profession; changed = true; }
      if (u.domain && u.domain !== existingUser.domain) { existingUser.domain = u.domain; changed = true; }
      if (u.phone && u.phone !== existingUser.phone) { existingUser.phone = u.phone; changed = true; }
      if (u.bio && u.bio !== existingUser.bio) { existingUser.bio = u.bio; changed = true; }
      if (u.photo && u.photo !== existingUser.photo) { existingUser.photo = u.photo; changed = true; }
      if (u.claimedDirectoryId && !existingUser.claimedDirectoryId) { existingUser.claimedDirectoryId = u.claimedDirectoryId; changed = true; }
      if (u.claimedTeacherId && !existingUser.claimedTeacherId) { existingUser.claimedTeacherId = u.claimedTeacherId; changed = true; }
    }

    if (changed && typeof saveAllUsers === 'function') {
      saveAllUsers(allUsers);
    }

    if (isApproved && typeof AppState !== 'undefined' && Array.isArray(AppState.directory) && !isTeacher) {
      let existingDir = null;
      if (u.claimedDirectoryId) {
        existingDir = AppState.directory.find(d => String(d.id) === String(u.claimedDirectoryId));
      }
      if (!existingDir) {
        existingDir = AppState.directory.find(d =>
          (cleanEmail && d.email && d.email.toLowerCase() === cleanEmail) ||
          (cleanPhone && cleanPhone.length === 10 && d.phone && d.phone.replace(/\D/g, '').slice(-10) === cleanPhone) ||
          (d.name && d.name.toLowerCase() === u.name.toLowerCase().trim() && parseInt(d.batch, 10) === uBatch)
        );
      }

      if (existingDir) {
        if (u.name && u.name.trim() !== existingDir.name) { existingDir.name = u.name.trim(); changed = true; }
        if (u.photo && u.photo !== existingDir.photo) { existingDir.photo = u.photo; existingDir.avatarImage = u.photo; changed = true; }
        if (u.house && u.house !== existingDir.house) { existingDir.house = u.house; existingDir.badge = u.house; changed = true; }
        if (u.profession && u.profession !== existingDir.role) { existingDir.role = u.profession; changed = true; }
        if (u.city && u.city !== existingDir.location) { existingDir.location = u.city; existingDir.city = u.city; changed = true; }
        if (u.domain && u.domain !== existingDir.domain) { existingDir.domain = u.domain; changed = true; }
        if (u.phone && u.phone !== existingDir.phone) { existingDir.phone = u.phone; changed = true; }
        if (u.bio && u.bio !== existingDir.bio) { existingDir.bio = u.bio; changed = true; }
        if (cleanEmail && !existingDir.email) { existingDir.email = cleanEmail; changed = true; }
        if (!existingDir.claimed) { existingDir.claimed = true; changed = true; }
        if (!existingDir.verified) { existingDir.verified = true; changed = true; }
      } else {
        const initials = u.name.trim().split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'NV';
        AppState.directory.unshift({
          id: u.id || `dir-${Date.now()}`,
          name: u.name.trim(),
          initials: initials,
          batch: uBatch,
          house: u.house || 'Aravali',
          role: u.profession || 'Alumnus',
          location: u.city || 'India',
          domain: u.domain || 'General',
          email: cleanEmail,
          phone: u.phone || '',
          badge: u.house || 'Aravali',
          tag: 'Alumnus',
          verified: true,
          claimed: true,
          photo: u.photo || null,
          bio: u.bio || `${u.profession || 'Alumnus'} • Batch of ${uBatch} (${u.house || 'Aravali'} House).`
        });
        changed = true;
      }
    }

    if (isApproved && isTeacher && typeof AppState !== 'undefined' && Array.isArray(AppState.teachers)) {
      const existingTch = AppState.teachers.find(t =>
        (u.claimedTeacherId && String(t.id) === String(u.claimedTeacherId)) ||
        (cleanEmail && t.email && t.email.toLowerCase() === cleanEmail) ||
        (cleanPhone && cleanPhone.length === 10 && (t.phonePrivate || t.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone) ||
        (t.name && t.name.toLowerCase() === u.name.toLowerCase().trim())
      );
      if (existingTch) {
        if (u.subject) existingTch.subject = u.subject;
        if (u.designation || u.profession) existingTch.post = u.designation || u.profession;
        if (u.photo && u.photo !== existingTch.photo) existingTch.photo = u.photo;
        if (u.bio && u.bio !== existingTch.message) existingTch.message = u.bio;
        existingTch.claimed = true;
        changed = true;
      }
    }

    if (typeof AppState !== 'undefined') {
      if (!Array.isArray(AppState.pendingRegistrations)) AppState.pendingRegistrations = [];
      const pIdx = AppState.pendingRegistrations.findIndex(p =>
        (cleanEmail && (p.email || '').toLowerCase() === cleanEmail) ||
        (cleanPhone && cleanPhone.length === 10 && (p.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone)
      );
      if (isApproved) {
        if (pIdx !== -1) {
          AppState.pendingRegistrations.splice(pIdx, 1);
          changed = true;
        }
      } else if (pIdx === -1) {
        AppState.pendingRegistrations.unshift({
          id: u.id || `reg-${Date.now()}`,
          name: u.name.trim(),
          email: cleanEmail,
          phone: u.phone || '',
          batch: uBatch,
          house: u.house || 'Aravali',
          role: u.profession || (isTeacher ? 'Faculty' : 'Alumnus'),
          city: u.city || 'India',
          domain: u.domain || (isTeacher ? 'Academics' : 'General'),
          isTeacher: isTeacher,
          claimedDirectoryId: u.claimedDirectoryId || null,
          claimedTeacherId: u.claimedTeacherId || null,
          date: u.date || (new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' (Cloud Synced)'),
          status: 'pending'
        });
        changed = true;
      }
    }

    if (changed) {
      if (typeof saveAppData === 'function') saveAppData();
      if (isApproved && window.AlumniStorageEngine && typeof window.AlumniStorageEngine.buildCacheIndexes === 'function' && AppState && AppState.directory) {
        window.AlumniStorageEngine.buildCacheIndexes(AppState.directory);
        if (typeof window !== 'undefined') window._dirCacheLen = AppState.directory.length;
      } else if (isApproved && typeof window !== 'undefined') {
        window._dirCacheLen = -1;
      }
      const curTab = (typeof AppState !== 'undefined' && AppState.activeTab) || 'home';
      if (typeof updateQueueBadges === 'function') updateQueueBadges();
      if (curTab === 'admin') {
        if (typeof renderAdminRegistrations === 'function') renderAdminRegistrations();
        if (typeof renderAdminQueue === 'function') renderAdminQueue();
        if (typeof renderAuditLogs === 'function') renderAuditLogs();
      } else if (curTab === 'directory' && isApproved) {
        if (typeof renderDirectory === 'function') renderDirectory();
      } else if (curTab === 'teachers' && isApproved) {
        if (typeof renderTeachers === 'function') renderTeachers();
      }
    }

    return changed;
  }

  function applyRegEvent(evt) {
    if (!evt || !evt.type || !evt.payload) return false;
    if (evt.type === 'REGISTRATION_SUBMITTED') {
      return processRegistrationPayload(evt.payload, evt.payload.status === 'approved');
    }
    if (evt.type === 'REGISTRATION_APPROVED' || evt.type === 'PROFILE_UPDATED' || evt.type === 'PROFILE_CLAIMED') {
      return processRegistrationPayload(evt.payload, true);
    }
    if (evt.type === 'ROLE_UPDATED') {
      const { email, name, role, roleTitle } = evt.payload;
      let changed = false;
      const allUsers = (typeof getAllUsers === 'function') ? getAllUsers() : [];
      const u = allUsers.find(x => (email && (x.email || '').toLowerCase() === email.toLowerCase()) || (name && x.name.toLowerCase() === name.toLowerCase()));
      if (u && (u.role !== role || u.roleTitle !== roleTitle)) {
        u.role = role;
        if (roleTitle) u.roleTitle = roleTitle;
        if (typeof saveAllUsers === 'function') saveAllUsers(allUsers);
        changed = true;
      }
      if (typeof AppState !== 'undefined' && Array.isArray(AppState.directory)) {
        const d = AppState.directory.find(x => (email && (x.email || '').toLowerCase() === email.toLowerCase()) || (name && x.name.toLowerCase() === name.toLowerCase()));
        if (d && d.systemRole !== role) {
          d.systemRole = role;
          changed = true;
        }
      }
      if (changed) {
        if (typeof saveAppData === 'function') saveAppData();
        if (typeof renderDirectory === 'function') renderDirectory();
        if (typeof renderAdminQueue === 'function') renderAdminQueue();
      }
      return changed;
    }
    if (evt.type === 'PROFILE_DELETED') {
      const { name, email } = evt.payload;
      let changed = false;
      if (typeof AppState !== 'undefined' && Array.isArray(AppState.directory)) {
        const idx = AppState.directory.findIndex(d => (email && (d.email || '').toLowerCase() === email.toLowerCase()) || (name && d.name.toLowerCase() === name.toLowerCase()));
        if (idx !== -1) {
          AppState.directory.splice(idx, 1);
          changed = true;
        }
      }
      if (changed) {
        if (typeof saveAppData === 'function') saveAppData();
        if (typeof renderDirectory === 'function') renderDirectory();
        if (typeof renderBatchLeaderboard === 'function') renderBatchLeaderboard();
      }
      return changed;
    }
    if (evt.type === 'TEACHER_UPDATED' || evt.type === 'TEACHER_ENROLLED' || evt.type === 'TEACHER_TRIBUTE') {
      const tData = evt.payload;
      if (typeof AppState === 'undefined' || !Array.isArray(AppState.teachers)) return false;
      let changed = false;
      const existing = AppState.teachers.find(t =>
        (tData.id && String(t.id) === String(tData.id)) ||
        (tData.name && t.name.toLowerCase() === tData.name.toLowerCase())
      );
      if (existing) {
        if (tData.message && tData.message !== existing.message) { existing.message = tData.message; changed = true; }
        if (tData.photo && tData.photo !== existing.photo) { existing.photo = tData.photo; changed = true; }
        if (typeof tData.pranamCount === 'number' && tData.pranamCount > (existing.pranamCount || 0)) {
          existing.pranamCount = tData.pranamCount;
          changed = true;
        }
        if (Array.isArray(tData.tributes)) {
          if (!Array.isArray(existing.tributes)) existing.tributes = [];
          tData.tributes.forEach(tr => {
            if (!existing.tributes.some(x => (tr.id && x.id === tr.id) || (x.author === tr.author && x.text === tr.text))) {
              existing.tributes.push(tr);
              changed = true;
            }
          });
        }
      } else if (evt.type === 'TEACHER_ENROLLED' && tData.name) {
        AppState.teachers.unshift(tData);
        changed = true;
      }
      if (changed) {
        if (typeof saveAppData === 'function') saveAppData();
        if (typeof renderTeachers === 'function') renderTeachers();
      }
      return changed;
    }
    if (evt.type === 'AUDIT_LOG_CREATED' && evt.payload && evt.payload.id) {
      try {
        if (typeof localStorage !== 'undefined') {
          const key = 'JNVG_AUDIT_LOGS_V1';
          const logs = JSON.parse(localStorage.getItem(key) || '[]');
          const p = evt.payload;
          const isDup = logs.some(l => l.id === p.id || (l.type === p.type && l.actor === p.actor && l.details === p.details));
          if (!isDup) {
            logs.unshift(p);
            logs.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
            localStorage.setItem(key, JSON.stringify(logs.slice(0, 100)));
            if (typeof AppState !== 'undefined' && AppState.activeTab === 'admin' && typeof renderAuditLogs === 'function') {
              renderAuditLogs();
            }
            return true;
          }
        }
      } catch (e) {}
    }
    return false;
  }

  async function broadcastRegistration(userData) {
    const cleanReg = sanitizeForCloud(userData, 25000);
    const key = fbKey(cleanReg.email || cleanReg.phone || cleanReg.id || cleanReg.name);
    const fbPromise = fbWrite(`registrations/${key}`, { type: 'REGISTRATION_SUBMITTED', payload: cleanReg, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(REG_TOPIC, 'REGISTRATION_SUBMITTED', cleanReg);
    await fbPromise;
    return ok;
  }

  async function broadcastApproval(userObj) {
    const cleanUser = sanitizeForCloud(userObj, 25000);
    const key = fbKey(cleanUser.email || cleanUser.phone || cleanUser.id || cleanUser.name);
    const fbPromise = fbWrite(`registrations/${key}`, { type: 'REGISTRATION_APPROVED', payload: cleanUser, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(REG_TOPIC, 'REGISTRATION_APPROVED', cleanUser);
    await fbPromise;
    return ok;
  }

  async function broadcastProfileUpdate(userObj) {
    const cleanUser = sanitizeForCloud(userObj, 25000);
    const key = fbKey(cleanUser.email || cleanUser.phone || cleanUser.id || cleanUser.name);
    const fbPromise = fbWrite(`registrations/${key}`, { type: 'PROFILE_UPDATED', payload: cleanUser, updatedAt: Date.now() }, 'PUT');
    const hasLargePhoto = cleanUser && typeof cleanUser.photo === 'string' && cleanUser.photo.length > 2500;
    const baseUser = hasLargePhoto ? { ...cleanUser, photo: null, avatarImage: null } : cleanUser;
    const ok = await publishEvent(REG_TOPIC, 'PROFILE_UPDATED', baseUser);
    await fbPromise;
    return ok;
  }

  async function broadcastRoleUpdate(data) {
    const key = 'role_' + fbKey(data.email || data.name);
    const fbPromise = fbWrite(`registrations/${key}`, { type: 'ROLE_UPDATED', payload: data, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(REG_TOPIC, 'ROLE_UPDATED', data);
    await fbPromise;
    return ok;
  }

  async function broadcastProfileDelete(data) {
    const key = 'del_' + fbKey(data.email || data.name);
    const fbPromise = fbWrite(`registrations/${key}`, { type: 'PROFILE_DELETED', payload: data, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(REG_TOPIC, 'PROFILE_DELETED', data);
    await fbPromise;
    return ok;
  }

  async function broadcastTeacherUpdate(teacherObj, type = 'TEACHER_UPDATED') {
    const key = fbKey(teacherObj.id || teacherObj.name);
    const fbPromise = fbWrite(`teachers/${key}`, { type, payload: teacherObj, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(REG_TOPIC, type, teacherObj);
    await fbPromise;
    return ok;
  }

  async function syncRegistrations() {
    const [fbRegs, fbTeachers, fbLogs, ntfyEvents] = await Promise.all([
      fbRead('registrations'),
      fbRead('teachers'),
      fbRead('audit_logs', 'orderBy=%22%24key%22&limitToLast=15'),
      pollTopic(REG_TOPIC, 'all')
    ]);
    let anyChanged = false;
    const fbRegEmails = new Set();

    if (fbRegs && typeof fbRegs === 'object') {
      Object.values(fbRegs).filter(Boolean).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)).forEach(evt => {
        if (evt.payload && evt.payload.email) fbRegEmails.add(String(evt.payload.email).toLowerCase());
        if (applyRegEvent(evt)) anyChanged = true;
      });
    }
    if (fbTeachers && typeof fbTeachers === 'object') {
      Object.values(fbTeachers).filter(Boolean).forEach(evt => {
        if (applyRegEvent(evt)) anyChanged = true;
      });
    }
    if (fbLogs && typeof fbLogs === 'object') {
      Object.values(fbLogs).filter(Boolean).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)).forEach(evt => {
        if (applyRegEvent(evt)) anyChanged = true;
      });
    }
    ntfyEvents.forEach(evt => {
      // Do not let stale ntfy events overwrite authoritative Firebase RTDB registration state
      if ((evt.type === 'REGISTRATION_SUBMITTED' || evt.type === 'REGISTRATION_APPROVED') && evt.payload && evt.payload.email && fbRegEmails.has(String(evt.payload.email).toLowerCase())) {
        return;
      }
      if (applyRegEvent(evt)) anyChanged = true;
    });
    if (anyChanged) {
      console.log("[CloudSync] Registrations & Users synchronized across devices.");
    }
  }

  function startRegStream() {
    try {
      if (regEventSource) regEventSource.close();
      if (typeof EventSource !== 'undefined') {
        regEventSource = new EventSource(`${BASE_URL}/${REG_TOPIC}/sse`);
        regEventSource.onmessage = async (e) => {
          try {
            const item = JSON.parse(e.data);
            const data = await parseNtfyItem(item);
            if (!data) return;
            applyRegEvent(data);
          } catch (err) {}
        };
      }
    } catch (e) {}
  }

  // ==========================================
  // 3. UNIVERSAL PLATFORM ACTIVITY SYNC
  // ==========================================

  function applyActivityEvent(evt) {
    if (typeof AppState === 'undefined' || !evt || !evt.type || !evt.payload) return false;
    const p = evt.payload;
    let changed = false;

    if (evt.type === 'RSVP_SUBMITTED') {
      if (!Array.isArray(AppState.rsvps)) AppState.rsvps = [];
      const exists = AppState.rsvps.some(r => (p.id && r.id === p.id) || (p.email && r.email && r.email.toLowerCase() === p.email.toLowerCase()));
      if (!exists) {
        AppState.rsvps.unshift(p);
        changed = true;
        if (typeof renderRsvpTable === 'function') renderRsvpTable();
      }
    } else if (evt.type === 'CULTURAL_ACT_SUBMITTED') {
      if (!Array.isArray(AppState.culturalActs)) AppState.culturalActs = [];
      if (!AppState.culturalActs.some(a => String(a.id) === String(p.id))) {
        AppState.culturalActs.unshift(p);
        changed = true;
        if (typeof renderCulturalActs === 'function') renderCulturalActs();
      }
    } else if (evt.type === 'CULTURAL_ACT_NOTES') {
      if (Array.isArray(AppState.culturalActs)) {
        const act = AppState.culturalActs.find(a => String(a.id) === String(p.actId));
        if (act && (act.notes !== p.notes || act.status !== p.status)) {
          if (p.notes !== undefined) act.notes = p.notes;
          if (p.status !== undefined) act.status = p.status;
          changed = true;
          if (typeof renderCulturalActs === 'function') renderCulturalActs();
        }
      }
    } else if (evt.type === 'SCHEDULE_ADDED') {
      if (!Array.isArray(AppState.meetSchedule)) AppState.meetSchedule = [];
      if (!AppState.meetSchedule.some(s => String(s.id) === String(p.id))) {
        AppState.meetSchedule.push(p);
        changed = true;
        if (typeof renderMeetSchedule === 'function') renderMeetSchedule();
      }
    } else if (evt.type === 'SCHEDULE_DELETED') {
      if (Array.isArray(AppState.meetSchedule)) {
        const idx = AppState.meetSchedule.findIndex(s => String(s.id) === String(p.eventId));
        if (idx !== -1) {
          AppState.meetSchedule.splice(idx, 1);
          changed = true;
          if (typeof renderMeetSchedule === 'function') renderMeetSchedule();
        }
      }
    } else if (evt.type === 'DONATION_SUBMITTED') {
      if (!Array.isArray(AppState.contributions)) AppState.contributions = [];
      if (!AppState.contributions.some(c => (p.id && c.id === p.id) || (p.utr && c.utr === p.utr))) {
        AppState.contributions.unshift(p);
        changed = true;
        if (typeof renderContributionLedger === 'function') renderContributionLedger();
      }
    } else if (evt.type === 'HELP_REQUEST_SUBMITTED') {
      if (!Array.isArray(AppState.helpRequests)) AppState.helpRequests = [];
      if (!AppState.helpRequests.some(h => String(h.id) === String(p.id))) {
        AppState.helpRequests.unshift(p);
        changed = true;
        if (typeof renderHelpRequests === 'function') renderHelpRequests();
        if (typeof renderAdminQueue === 'function') renderAdminQueue();
      }
    } else if (evt.type === 'HELP_REQUEST_NOTE') {
      if (Array.isArray(AppState.helpRequests)) {
        const req = AppState.helpRequests.find(h => String(h.id) === String(p.requestId));
        if (req) {
          if (p.adminNotes !== undefined) req.adminNotes = p.adminNotes;
          if (p.status) req.status = p.status;
          if (p.statusLabel) req.statusLabel = p.statusLabel;
          if (p.currentTier) req.currentTier = p.currentTier;
          if (Array.isArray(p.resolutionNotes)) req.resolutionNotes = p.resolutionNotes;
          changed = true;
          if (typeof renderHelpRequests === 'function') renderHelpRequests();
        }
      }
    } else if (evt.type === 'NOTABLE_MESSAGE_SUBMITTED') {
      if (!Array.isArray(AppState.notableMessages)) AppState.notableMessages = [];
      if (!AppState.notableMessages.some(m => String(m.id) === String(p.id))) {
        AppState.notableMessages.unshift(p);
        changed = true;
        if (typeof renderNotableMessages === 'function') renderNotableMessages();
      }
    } else if (evt.type === 'SUGGESTION_SUBMITTED') {
      try {
        if (typeof localStorage !== 'undefined') {
          const key = 'JNVG_ADMIN_SUGGESTIONS_V1';
          const list = JSON.parse(localStorage.getItem(key) || '[]');
          if (!list.some(s => s.id === p.id || (s.text === p.text && s.author === p.author))) {
            list.unshift(p);
            localStorage.setItem(key, JSON.stringify(list));
            if (typeof renderAdminSuggestions === 'function') renderAdminSuggestions();
            changed = true;
          }
        }
      } catch (e) {}
    }

    if (changed && typeof saveAppData === 'function') {
      saveAppData();
    }
    return changed;
  }

  async function broadcastActivity(eventType, payload) {
    const key = fbKey(payload.id || payload.actId || payload.requestId || payload.eventId || ('act_' + Date.now()));
    const fbPromise = fbWrite(`activities/${key}`, { type: eventType, payload, updatedAt: Date.now() }, 'PUT');
    const ok = await publishEvent(ACTIVITY_TOPIC, eventType, payload);
    await fbPromise;
    return ok;
  }

  async function syncActivities() {
    const [fbActs, ntfyEvents] = await Promise.all([
      fbRead('activities'),
      pollTopic(ACTIVITY_TOPIC, 'all')
    ]);
    let anyChanged = false;
    if (fbActs && typeof fbActs === 'object') {
      Object.values(fbActs).filter(Boolean).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)).forEach(evt => {
        if (applyActivityEvent(evt)) anyChanged = true;
      });
    }
    ntfyEvents.forEach(evt => {
      if (applyActivityEvent(evt)) anyChanged = true;
    });
    if (anyChanged) {
      console.log("[CloudSync] Platform activities synchronized across devices.");
    }
  }

  function startActivityStream() {
    try {
      if (activityEventSource) activityEventSource.close();
      if (typeof EventSource !== 'undefined') {
        activityEventSource = new EventSource(`${BASE_URL}/${ACTIVITY_TOPIC}/sse`);
        activityEventSource.onmessage = async (e) => {
          try {
            const item = JSON.parse(e.data);
            const data = await parseNtfyItem(item);
            if (data) applyActivityEvent(data);
          } catch (err) {}
        };
      }
    } catch (e) {}
  }

  // ==========================================
  // 4. DIRECT CHAT MESSAGING (Firebase RTDB Only — No Public ntfy.sh DMs)
  // ==========================================

  async function sendChatMessage(msg) {
    if (!msg || !msg.recipientName) return false;
    const topic = sanitizeTopic(msg.recipientName);
    return await fbWrite(`chats/${topic}/${fbKey(msg.id)}`, { type: 'NEW_CHAT_MESSAGE', payload: msg, updatedAt: Date.now() }, 'PUT');
  }

  function getMyChatTopics(curUser) {
    const topics = [sanitizeTopic(curUser.name)];
    const isAdmin = curUser.role === 'admin' || (curUser.email && curUser.email.toLowerCase() === 'ashfaque15tr@gmail.com');
    if (isAdmin) {
      const alias = sanitizeTopic('JNVGFamily Admin');
      if (!topics.includes(alias)) topics.push(alias);
    }
    return topics;
  }

  async function syncChatMessages() {
    const curUser = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
    if (!curUser || !curUser.name || curUser.role === 'guest') return;

    const myTopics = getMyChatTopics(curUser);
    const allMsgs = (typeof getAllChatMessages === 'function') ? getAllChatMessages() : [];
    let hasNew = false;

    for (const myTopic of myTopics) {
      const fbChats = await fbRead(`chats/${myTopic}`);
      const combined = (fbChats && typeof fbChats === 'object') ? Object.values(fbChats).filter(Boolean) : [];

      combined.forEach(evt => {
        if (evt.type === 'NEW_CHAT_MESSAGE' && evt.payload && evt.payload.id) {
          const m = evt.payload;
          const isAdmin = curUser.role === 'admin' || (curUser.email && curUser.email.toLowerCase() === 'ashfaque15tr@gmail.com');
          const isRecipient = (m.recipientName && m.recipientName.toLowerCase() === curUser.name.toLowerCase()) ||
                              (isAdmin && m.recipientName && m.recipientName.toLowerCase() === 'jnvgfamily admin') ||
                              (m.recipientId && m.recipientId === curUser.id);
          if (isRecipient && !allMsgs.some(existing => existing.id === m.id)) {
            allMsgs.push(m);
            hasNew = true;
          }
        }
      });
    }

    if (hasNew) {
      if (typeof saveAllChatMessages === 'function') saveAllChatMessages(allMsgs);
      if (typeof refreshInboxBadge === 'function') refreshInboxBadge();
      if (typeof renderChatConversations === 'function') renderChatConversations();
      if (typeof renderActiveChatMessages === 'function') renderActiveChatMessages();
    }
  }

  function startChatStream() {
    // Public ntfy.sh DM streaming disabled for member privacy; messages sync via Firebase RTDB
  }

  async function syncAll(force = false) {
    const now = Date.now();
    if (!force && (now - lastFullSyncAt) < SYNC_COOLDOWN_MS) {
      return;
    }
    lastFullSyncAt = now;
    await flushOutbox();
    await Promise.all([
      syncFeed(),
      syncRegistrations(),
      syncActivities(),
      syncChatMessages()
    ]);
  }

  function init() {
    console.log("[CloudSync] Initializing JNV Alumni Hardened Cloud Sync Engine...");

    syncAll(true);

    startFeedStream();
    startRegStream();
    startActivityStream();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        syncAll(true);
      });
    }

    if (pollIntervalTimer) clearInterval(pollIntervalTimer);
    pollIntervalTimer = setInterval(() => {
      syncAll(true);
    }, BG_POLL_MS);
  }

  return {
    init,
    syncAll,
    flushOutbox,
    broadcastFeedPost,
    broadcastFeedLike,
    broadcastFeedComment,
    broadcastDeleteFeedPost,
    syncFeed,
    startFeedStream,
    broadcastRegistration,
    broadcastApproval,
    broadcastProfileUpdate,
    broadcastRoleUpdate,
    broadcastProfileDelete,
    broadcastTeacherUpdate,
    syncRegistrations,
    startRegStream,
    broadcastActivity,
    syncActivities,
    startActivityStream,
    sendChatMessage,
    syncChatMessages,
    startChatStream,
    firebaseSignUp,
    firebaseSignIn,
    firebaseSendEmailVerification,
    firebaseSendPasswordReset,
    firebaseRefreshIdToken,
    publish: async (eventType, payload) => {
      if (eventType === 'AUDIT_LOG_CREATED') {
        const fbPromise = fbWrite(`audit_logs/${fbKey(payload.id)}`, { type: 'AUDIT_LOG_CREATED', payload, updatedAt: Date.now() }, 'PUT');
        const ok = await publishEvent(REG_TOPIC, 'AUDIT_LOG_CREATED', payload);
        await fbPromise;
        return ok;
      }
      return await broadcastActivity(eventType, payload);
    }
  };
})();

if (typeof window !== 'undefined') {
  window.AlumniCloudSync = AlumniCloudSync;
}
