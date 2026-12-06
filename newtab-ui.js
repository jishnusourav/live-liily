(() => {
  const timeEl = document.getElementById('asciiTime');
  const ampmEl = document.getElementById('asciiAmpm');
  const greetTextEl = document.getElementById('greetingText');
  const userNameEl = document.getElementById('userName');
  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');
  const engineBtn = document.getElementById('engineBtn');
  const shortcutsEl = document.getElementById('shortcuts');

  // 1. Live Clock & Greeting
  function updateClock() {
    const now = new Date();
    let h = now.getHours();
    const m = String(now.getMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const hStr = String(h).padStart(2, '0');

    if (timeEl) timeEl.textContent = `${hStr}:${m}`;
    if (ampmEl) ampmEl.textContent = ampm;

    if (greetTextEl) {
      const hr = now.getHours();
      const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
      greetTextEl.textContent = `${greet},`;
    }
  }
  updateClock();
  setInterval(updateClock, 1000);

  // 2. Personalized Name (stored locally)
  const storedName = localStorage.getItem('living_lilies_name') || 'Jishnu';
  if (userNameEl) {
    userNameEl.textContent = storedName;
    userNameEl.addEventListener('click', () => {
      const next = prompt('Enter your name for the New Tab greeting:', userNameEl.textContent);
      if (next && next.trim()) {
        const clean = next.trim().slice(0, 24);
        userNameEl.textContent = clean;
        localStorage.setItem('living_lilies_name', clean);
      }
    });
  }

  // 3. Search Engine Toggle (Brave Search / Google)
  const ENGINES = [
    { name: 'Brave', action: 'https://search.brave.com/search', badge: '🦁', placeholder: 'Search with Brave' },
    { name: 'Google', action: 'https://www.google.com/search', badge: 'G', placeholder: 'Search with Google' }
  ];
  let engineIdx = Number(localStorage.getItem('living_lilies_engine') || 0) % ENGINES.length;

  function syncEngine() {
    const eng = ENGINES[engineIdx];
    if (searchForm) searchForm.action = eng.action;
    if (engineBtn) {
      engineBtn.textContent = eng.badge;
      engineBtn.title = `Search engine: ${eng.name} (click to switch)`;
    }
    if (searchInput) searchInput.placeholder = eng.placeholder;
  }
  syncEngine();

  if (engineBtn) {
    engineBtn.addEventListener('click', () => {
      engineIdx = (engineIdx + 1) % ENGINES.length;
      localStorage.setItem('living_lilies_engine', String(engineIdx));
      syncEngine();
    });
  }

  // 4. Shortcuts (Brave chrome.topSites with clean fallback)
  const DEFAULT_SHORTCUTS = [
    { title: 'GitHub', url: 'https://github.com' },
    { title: 'YouTube', url: 'https://youtube.com' },
    { title: 'Gmail', url: 'https://mail.google.com' },
    { title: 'ChatGPT', url: 'https://chatgpt.com' }
  ];

  function renderShortcuts(sites) {
    if (!shortcutsEl) return;
    shortcutsEl.innerHTML = '';
    const list = sites.slice(0, 6);

    for (const site of list) {
      const a = document.createElement('a');
      a.className = 'shortcut-pill glass';
      a.href = site.url;
      a.rel = 'noopener noreferrer';

      try {
        const host = new URL(site.url).hostname;
        const img = document.createElement('img');
        img.className = 'shortcut-favicon';
        img.alt = '';
        img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`;
        img.onerror = () => { img.style.display = 'none'; };
        a.appendChild(img);
      } catch (_) {}

      const label = document.createElement('span');
      label.textContent = (site.title || site.url).slice(0, 16);
      a.appendChild(label);
      shortcutsEl.appendChild(a);
    }
  }

  if (typeof chrome !== 'undefined' && chrome.topSites && typeof chrome.topSites.get === 'function') {
    chrome.topSites.get(sites => {
      if (Array.isArray(sites) && sites.length > 0) {
        renderShortcuts(sites);
      } else {
        renderShortcuts(DEFAULT_SHORTCUTS);
      }
    });
  } else {
    renderShortcuts(DEFAULT_SHORTCUTS);
  }
})();
