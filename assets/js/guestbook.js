(function () {
  // Shared Supabase REST client (assets/js/supabase-client.js, deferred from
  // the head); created on DOMContentLoaded, null when config is unavailable.
  let client = null;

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

  let statusTimer = null;

  function showStatus(msg, isError) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = 'gb-status' + (isError ? ' gb-status-error' : '');
    statusEl.hidden = false;
    // A new status must not be hidden early by the previous one's timer.
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusEl.hidden = true; }, 4000);
  }

  // Load Messages
  async function loadMessages() {
    if (!messagesContainer) return;
    if (!client) {
      messagesContainer.innerHTML = '<p>Guestbook is temporarily unavailable.</p>';
      return;
    }

    let response;
    try {
      response = await client.request('/rest/v1/guestbook_messages?select=name,message,created_at&order=created_at.desc&limit=20');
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

  // Postgres char_length() counts Unicode code points, so the frontend
  // must too: String.length/slice count UTF-16 code units and can split a
  // surrogate pair. Spreading a string iterates code points.
  function codePointLength(text) {
    return [...text].length;
  }

  function normalizeName(rawName) {
    const name = String(rawName || '').trim();
    if (!name) return 'Anonymous';
    return [...name].slice(0, 50).join('');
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
    const response = await client.request('/rest/v1/rpc/submit_guestbook_message', {
      method: 'POST',
      body: JSON.stringify({ p_name: name, p_message: message, p_honeypot: honeypot })
    });
    if (response.ok) return { error: null };
    const body = await response.json().catch(() => ({}));
    return { error: new Error(body.message || 'Unable to post message.') };
  }

  async function handleFormSubmit(event) {
    event.preventDefault();

    if (!client) {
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
    if (codePointLength(message) < 2) {
      showStatus('Message is too short.', true);
      return;
    }
    if (codePointLength(message) > 500) {
      showStatus('Message is too long (500 characters maximum).', true);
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

    try {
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
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerText = 'Sign Guestbook';
    }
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
      charCount.textContent = codePointLength(messageInput.value);
    });
    formEl.addEventListener('submit', handleFormSubmit);

    messagesContainer.innerHTML = '<p>Loading messages...</p>';
    client = window.SiteSupabase?.create() || null;
    await loadMessages();
  });
})();
