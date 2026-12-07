(function () {
  let supabaseConfig = null;
  const REQUEST_TIMEOUT_MS = 8000;

  function resolveSupabaseConfig() {
    let cfg = {};
    const configEl = document.getElementById('supabase-config');
    if (configEl) {
      try {
        cfg = JSON.parse(configEl.textContent || '{}');
      } catch (e) {
        cfg = {};
      }
    }

    const supabaseUrl = cfg.supabaseUrl;
    const supabaseKey = cfg.supabaseAnonKey;
    if (!supabaseUrl || !supabaseKey) return null;
    return { supabaseUrl, supabaseKey };
  }

  function headers() {
    return {
      'apikey': supabaseConfig.supabaseKey,
      'Authorization': `Bearer ${supabaseConfig.supabaseKey}`,
      'Content-Type': 'application/json'
    };
  }

  async function request(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(`${supabaseConfig.supabaseUrl}${path}`, {
        ...options,
        headers: { ...headers(), ...(options.headers || {}) },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const messagesContainer = document.getElementById('gb-messages');
  const formEl = document.getElementById('gb-form');
  const submitBtn = document.getElementById('gb-submit');
  const statusEl = document.getElementById('gb-status');
  const messageInput = document.getElementById('gb-message');
  const nameInput = document.getElementById('gb-name');
  const honeypotInput = document.getElementById('gb-website');
  const charCount = document.getElementById('gb-char-count');

  // Rate limiting: 30-second cooldown between posts
  const COOLDOWN_MS = 30000;
  const LAST_POST_KEY = 'guestbook:last-post-time';

  function getLastPostTime() {
    try {
      const value = localStorage.getItem(LAST_POST_KEY);
      return value ? Number(value) : 0;
    } catch (e) {
      return 0;
    }
  }

  function setLastPostTime(timestamp) {
    try {
      localStorage.setItem(LAST_POST_KEY, String(timestamp));
    } catch (e) {
      // Ignore storage errors.
    }
  }

  function showStatus(msg, isError) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = 'gb-status' + (isError ? ' gb-status-error' : '');
    statusEl.hidden = false;
    setTimeout(() => { statusEl.hidden = true; }, 4000);
  }

  // Load Messages
  async function loadMessages() {
    if (!messagesContainer) return;
    if (!supabaseConfig) {
      messagesContainer.innerHTML = '<p>Guestbook is temporarily unavailable.</p>';
      return;
    }

    let response;
    try {
      response = await request('/rest/v1/guestbook_messages?select=name,message,created_at&order=created_at.desc&limit=20');
    } catch (e) {
      messagesContainer.innerHTML = '<p>Error loading messages.</p>';
      return;
    }
    if (!response.ok) {
      messagesContainer.innerHTML = '<p>Error loading messages.</p>';
      return;
    }

    const data = await response.json().catch(() => null);
    if (!Array.isArray(data) || data.length === 0) {
      messagesContainer.innerHTML = '<p>No messages yet. Be the first!</p>';
      return;
    }

    messagesContainer.innerHTML = data.map((msg) => `
        <div class="gb-message-item">
            <strong>${escapeHtml(msg.name)}</strong>
            <small>${formatDate(msg.created_at)}</small>
            <div class="gb-message-text">${escapeHtml(msg.message)}</div>
        </div>
    `).join('');
  }

  function normalizeName(rawName) {
    const name = String(rawName || '').trim();
    if (!name) return 'Anonymous';
    return name.slice(0, 50);
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
  }

  function isLikelySpam(message) {
    const lower = message.toLowerCase();
    return lower.includes('http://') || lower.includes('https://') || lower.includes('[url]');
  }

  async function submitGuestbookMessage(name, message, honeypot) {
    const response = await request('/rest/v1/rpc/submit_guestbook_message', {
      method: 'POST',
      body: JSON.stringify({ p_name: name, p_message: message, p_honeypot: honeypot })
    });
    if (response.ok) return { error: null };
    const body = await response.json().catch(() => ({}));
    return { error: new Error(body.message || 'Unable to post message.') };
  }

  async function handleFormSubmit(event) {
    event.preventDefault();

    if (!supabaseConfig) {
      showStatus('Guestbook is temporarily unavailable.', true);
      return;
    }

    if (honeypotInput.value.trim() !== '') {
      showStatus('Submission blocked.', true);
      return;
    }

    const name = normalizeName(nameInput.value);
    const message = messageInput.value.trim();

    if (!message) {
      showStatus('Please enter a message.', true);
      return;
    }
    if (message.length < 2) {
      showStatus('Message is too short.', true);
      return;
    }
    if (isLikelySpam(message)) {
      showStatus('Links are not allowed in messages.', true);
      return;
    }

    // Rate limiting check
    const now = Date.now();
    const lastPostTime = getLastPostTime();
    if (now - lastPostTime < COOLDOWN_MS) {
      const remaining = Math.ceil((COOLDOWN_MS - (now - lastPostTime)) / 1000);
      showStatus(`Please wait ${remaining}s before posting again.`, true);
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerText = 'Posting...';

    let error = null;
    try {
      ({ error } = await submitGuestbookMessage(name, message, honeypotInput.value.trim()));
    } catch (e) {
      error = e;
    }

    if (error) {
      showStatus('Failed to post message: ' + (error.message || 'Unknown error'), true);
    } else {
      setLastPostTime(Date.now());
      messageInput.value = '';
      nameInput.value = '';
      honeypotInput.value = '';
      charCount.textContent = '0';
      showStatus('Message posted successfully!', false);
      await loadMessages();
    }

    submitBtn.disabled = false;
    submitBtn.innerText = 'Sign Guestbook';
  }

  // Utility to prevent XSS
  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // Initialize after layout scripts (including supabase-config) have run.
  document.addEventListener('DOMContentLoaded', async () => {
    const requiredElements = [
      messagesContainer,
      formEl,
      submitBtn,
      statusEl,
      messageInput,
      nameInput,
      honeypotInput,
      charCount
    ];
    if (requiredElements.some((el) => !el)) {
      console.error('Guestbook UI initialization failed: required elements are missing.');
      return;
    }

    messageInput.addEventListener('input', () => {
      charCount.textContent = messageInput.value.length;
    });
    formEl.addEventListener('submit', handleFormSubmit);

    messagesContainer.innerHTML = '<p>Loading messages...</p>';
    supabaseConfig = resolveSupabaseConfig();
    await loadMessages();
  });
})();
