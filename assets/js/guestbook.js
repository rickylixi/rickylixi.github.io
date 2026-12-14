(function () {
  const client = window.SiteSupabase;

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
    statusEl.textContent = msg;
    statusEl.className = 'gb-status' + (isError ? ' gb-status-error' : '');
    statusEl.hidden = false;
    // A new status must not be hidden early by the previous one's timer.
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusEl.hidden = true; }, 4000);
  }

  function renderMessage({ name, message, created_at }) {
    const item = document.createElement('div');
    item.className = 'gb-message-item';
    const author = document.createElement('strong');
    author.textContent = name;
    const date = document.createElement('small');
    date.textContent = formatDate(created_at);
    const body = document.createElement('div');
    body.className = 'gb-message-text';
    body.textContent = message;
    item.append(author, ' ', date, body);
    return item;
  }

  let latestLoad = 0;
  async function loadMessages() {
    if (!client) {
      messagesContainer.textContent = 'Guestbook is temporarily unavailable.';
      return;
    }
    // The initial read can finish after a successful submission's refresh.
    const load = ++latestLoad;
    try {
      const response = await client.request('/rest/v1/guestbook_messages?select=name,message,created_at&order=created_at.desc&limit=20');
      if (!response.ok) throw new Error('Guestbook read failed');
      const messages = await response.json();
      if (load !== latestLoad) return;
      if (!Array.isArray(messages)) throw new Error('Invalid guestbook response');
      if (messages.length) messagesContainer.replaceChildren(...messages.map(renderMessage));
      else messagesContainer.textContent = 'No messages yet. Be the first!';
    } catch {
      if (load === latestLoad) messagesContainer.textContent = 'Error loading messages.';
    }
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
    if (response.ok) return;
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.message || 'Unable to post message.');
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (submitBtn.disabled) return;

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

    const length = codePointLength(message);
    if (!length) {
      showStatus('Please enter a message.', true);
      return;
    }
    if (length < 2) {
      showStatus('Message is too short.', true);
      return;
    }
    if (length > 500) {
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
    submitBtn.textContent = 'Posting...';
    try {
      await submitGuestbookMessage(name, message, honeypotInput.value.trim());
      setLastPostTime(Date.now());
      formEl.reset();
      charCount.textContent = '0';
      showStatus('Message posted successfully!', false);
      loadMessages();
    } catch (error) {
      showStatus('Failed to post message: ' + error.message, true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign Guestbook';
    }
  }

  messageInput.addEventListener('input', () => {
    charCount.textContent = codePointLength(messageInput.value);
  });
  formEl.addEventListener('submit', handleFormSubmit);
  messagesContainer.textContent = 'Loading messages...';
  loadMessages();
})();
