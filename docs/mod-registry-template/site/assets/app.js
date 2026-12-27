const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const state = {
  items: [],
  category: 'all',
  sort: 'featured',
  query: '',
};

const safeHref = (u) => {
  const s = String(u || '').trim();
  if (/^(https?:\/\/|\.\/|downloads\/|previews\/)/i.test(s)) return s;
  return '#';
};

const hueOf = (id) => {
  const presets = {
    'google-material-ui': 336,
    'ios26-liquid-glass': 210,
    'aria-original-ui': 160,
    'folia-tempera': 20,
    'folia-verse': 258,
  };
  if (presets[id] !== undefined) return presets[id];
  let h = 0;
  const s = String(id || 'm');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

const originBadge = (it) => {
  if (it.isAwesome) return { label: '外部链接', cls: 'is-ext' };
  if (it.channel === 'beta') return { label: '先行测试', cls: 'is-beta' };
  if (it.origin === 'official') return { label: '官方', cls: '' };
  return { label: '社区', cls: '' };
};

const formatSize = (n) => {
  const v = Number(n || 0);
  if (!v) return '';
  if (v < 1024) return `${v} B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1048576).toFixed(2)} MB`;
};

function initTheme() {
  const saved = localStorage.getItem('aria-compound-theme');
  const initial = saved === 'light' || saved === 'dark' ? saved : 'dark';
  document.documentElement.setAttribute('data-theme', initial);
  document.getElementById('themeToggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('aria-compound-theme', next);
  });
}

function filtered() {
  const q = state.query.trim().toLowerCase();
  const list = state.items.filter((it) => {
    if (state.category === 'awesome' && !it.isAwesome) return false;
    if (state.category !== 'all' && state.category !== 'awesome' && it.kind !== state.category) return false;
    if (!q) return true;
    const hay = `${it.name || ''} ${it.id || ''} ${it.author || ''} ${it.description || ''} ${(it.tags || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  if (state.sort === 'name') list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
  if (state.sort === 'version') list.sort((a, b) => String(b.version || '').localeCompare(String(a.version || ''), undefined, { numeric: true }));
  return list;
}

function renderHeroShowcase() {
  const showcase = document.getElementById('heroShowcase');
  const picks = state.items.filter((x) => !x.isAwesome && x.preview);
  const preferred = ['google-material-ui', 'ios26-liquid-glass', 'folia-tempera', 'aria-original-ui'];
  const ordered = [];
  for (const id of preferred) {
    const hit = picks.find((x) => x.id === id);
    if (hit && ordered.length < 3) ordered.push(hit);
  }
  for (const it of picks) {
    if (ordered.length >= 3) break;
    if (!ordered.includes(it)) ordered.push(it);
  }
  if (!ordered.length) return;
  // 把中间张（index 2）放在最前作为视觉焦点
  const fan = ordered.length === 3 ? [ordered[1], ordered[2], ordered[0]] : ordered;
  showcase.innerHTML = fan.map((it, idx) => (
    `<button type="button" class="fan-card pos-${idx}" data-detail="${esc(it.id)}" aria-label="${esc(it.name)}">
      <img src="${esc(safeHref(it.preview))}" alt="">
      <span>${esc(it.name.split('·')[0].trim())}</span>
    </button>`
  )).join('');
  showcase.querySelectorAll('[data-detail]').forEach((el) => {
    el.addEventListener('click', () => openDetail(el.getAttribute('data-detail')));
  });
}

function renderStats() {
  const mods = state.items.filter((x) => !x.isAwesome);
  const appearance = mods.filter((x) => x.kind === 'appearance').length;
  const vis = mods.filter((x) => x.kind === 'visualizer').length;
  const beta = mods.filter((x) => x.channel === 'beta').length;
  const awe = state.items.filter((x) => x.isAwesome).length;
  document.getElementById('heroStats').innerHTML = [
    `<span><b>${appearance}</b>外观与窗口</span>`,
    `<span><b>${vis}</b>歌词视觉</span>`,
    ...(beta ? [`<span><b>${beta}</b>先行测试</span>`] : []),
    `<span><b>${awe}</b>外部索引</span>`,
  ].join('');
}

function renderChips() {
  const counts = {
    all: state.items.length,
    appearance: state.items.filter((x) => !x.isAwesome && x.kind === 'appearance').length,
    visualizer: state.items.filter((x) => !x.isAwesome && x.kind === 'visualizer').length,
    recipe: state.items.filter((x) => !x.isAwesome && x.kind === 'recipe').length,
    awesome: state.items.filter((x) => x.isAwesome).length,
  };
  const defs = [
    ['all', '全部'],
    ['appearance', '外观与窗口'],
    ['visualizer', '歌词样式'],
    ['recipe', '视觉配方'],
    ['awesome', 'Awesome 外链'],
  ];
  const host = document.getElementById('categoryChips');
  host.innerHTML = defs.map(([k, label]) => (
    `<button type="button" class="chip${state.category === k ? ' active' : ''}" data-cat="${esc(k)}">${esc(label)}<sup>${counts[k]}</sup></button>`
  )).join('');
  host.querySelectorAll('.chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.category = btn.getAttribute('data-cat') || 'all';
      renderChips();
      renderGrid();
    });
  });
}

function renderGrid() {
  const list = filtered();
  document.getElementById('resultCount').textContent = `共 ${list.length} 项`;
  const grid = document.getElementById('modGrid');
  if (!list.length) {
    grid.innerHTML = '<div style="padding:36px;color:var(--ink-2);">没有匹配的模组。</div>';
    return;
  }
  grid.innerHTML = list.map((it) => {
    const b = originBadge(it);
    const mono = esc(String(it.name || it.id || 'M').trim().charAt(0).toUpperCase());
    const hue = hueOf(it.id);
    const cover = it.preview
      ? `<img src="${esc(safeHref(it.preview))}" alt="" loading="lazy">`
      : `<div class="card-wm" style="background:${esc(it.previewGradient || 'linear-gradient(135deg,#0f766e,#1e293b)')}">${mono}</div>`;
    const tags = (Array.isArray(it.tags) ? it.tags : []).slice(0, 3)
      .map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    const cta = it.isAwesome
      ? `<a class="btn" href="${esc(safeHref(it.url || it.homepage))}" target="_blank" rel="noopener noreferrer">前往仓库</a>`
      : `<a class="btn primary" href="${esc(safeHref(it.downloadUrl))}" download>下载 ${esc(formatSize(it.size))}</a>`;
    const trust = it.isAwesome
      ? '未经签名'
      : (it.signed ? '已签名校验' : '静态安全校验');
    return `
      <article class="card">
        <button type="button" class="card-cover" data-detail="${esc(it.id)}" aria-label="${esc(it.name)}">
          ${cover}
          <span class="badge-tl">${esc(it.isAwesome ? String(it.kind || 'EXT').toUpperCase() : (it.tier || 'L2'))}</span>
        </button>
        <div class="card-body">
          <div class="id-row">
            <span class="mono-avatar" style="--hue:${hue}">${mono}</span>
            <div class="id-text">
              <button type="button" class="card-title" data-detail="${esc(it.id)}">${esc(it.name)}</button>
              <div class="card-meta">
                <span class="author">${esc(it.author || 'Community')}</span>
                ${it.version ? `<span class="ver">· v${esc(it.version)}</span>` : ''}
              </div>
            </div>
            <span class="pill ${b.cls}">${esc(b.label)}</span>
          </div>
          <p class="card-desc">${esc(it.description || '')}</p>
          ${tags ? `<div class="tags">${tags}</div>` : ''}
          <div class="card-footer">
            <span class="trust">${esc(trust)}</span>
            <div class="actions">
              <button type="button" class="btn link" data-detail="${esc(it.id)}">详情</button>
              ${cta}
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');
  grid.querySelectorAll('[data-detail]').forEach((el) => {
    el.addEventListener('click', () => openDetail(el.getAttribute('data-detail')));
  });
}

function openDetail(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  const dlg = document.getElementById('detailDialog');
  const perms = Array.isArray(it.permissions) && it.permissions.length
    ? it.permissions.map((p) => `<div class="spec-row"><span>${esc(p)}</span></div>`).join('')
    : `<div class="spec-row"><span>${it.isAwesome ? '外部链接项目，未经过本仓库代码审查或签名。' : '无额外权限声明'}</span></div>`;
  const cover = it.preview
    ? `<img src="${esc(safeHref(it.preview))}" alt="">`
    : `<div class="card-wm" style="background:${esc(it.previewGradient || 'linear-gradient(135deg,#0f766e,#1e293b)')}">${esc(String(it.name || 'M').charAt(0))}</div>`;
  const cta = it.isAwesome
    ? `<a class="btn primary" href="${esc(safeHref(it.url || it.homepage))}" target="_blank" rel="noopener noreferrer">前往上游仓库</a>`
    : `<a class="btn primary" href="${esc(safeHref(it.downloadUrl))}" download>下载 ZIP（${esc(formatSize(it.size))}）</a>`;

  dlg.innerHTML = `
    <div class="dlg-hero">
      ${cover}
      <button type="button" class="dlg-close" id="dlgCloseBtn" aria-label="关闭">×</button>
    </div>
    <div class="dlg-scroll">
      <div>
        <h2 style="margin:0 0 4px;">${esc(it.name)}</h2>
        <div style="font-size:12.5px;color:var(--ink-2);">${esc(it.id)}${it.version ? ` · v${esc(it.version)}` : ''} · ${esc(it.author || 'Community')}</div>
      </div>
      <p class="dlg-desc">${esc(it.description || '')}</p>
      <div class="spec-box">
        <div class="spec-row"><span>类型</span><strong>${esc(it.kind || '-')}</strong></div>
        <div class="spec-row"><span>安全层级</span><strong>${esc(it.isAwesome ? '外部链接' : (it.tier || 'L2'))}</strong></div>
        ${it.sha256 ? `<div class="spec-row"><span>SHA-256</span><code>${esc(it.sha256)}</code></div>` : ''}
        ${it.license ? `<div class="spec-row"><span>许可证</span><strong>${esc(it.license)}</strong></div>` : ''}
      </div>
      <div class="spec-box">${perms}</div>
    </div>
    <div class="dlg-footer">
      <button type="button" class="btn" id="copyUrlBtn">${it.isAwesome ? '复制仓库链接' : '复制订阅地址'}</button>
      ${cta}
    </div>
  `;
  dlg.showModal();
  document.getElementById('dlgCloseBtn').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }, { once: true });
  document.getElementById('copyUrlBtn').addEventListener('click', async () => {
    const val = it.isAwesome ? (it.url || location.href) : new URL('./catalog.json', location.href).href;
    try {
      await navigator.clipboard.writeText(val);
      document.getElementById('copyUrlBtn').textContent = '已复制';
    } catch {
      document.getElementById('copyUrlBtn').textContent = '复制失败';
    }
  });
}

async function boot() {
  initTheme();
  const subUrl = new URL('./catalog.json', location.href).href;
  const subUrlCode = document.getElementById('subUrlCode');
  if (subUrlCode) subUrlCode.textContent = subUrl;

  const bindCopyBtn = (btnId, idleText) => {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(subUrl);
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = idleText; }, 1800);
      } catch {
        btn.textContent = '复制失败';
      }
    });
  };
  bindCopyBtn('copySubBtn', '复制 Aria 订阅地址');
  bindCopyBtn('copyGuideUrlBtn', '复制');

  const res = await fetch('./catalog.json');
  const data = await res.json();
  const mods = (data.mods || []).map((m) => ({ ...m, isAwesome: false }));
  const awe = (data.awesome || []).map((a) => ({ ...a, isAwesome: true }));
  state.items = [...mods, ...awe];
  if (data.updatedAt) {
    document.getElementById('updatedAt').textContent = `索引更新：${data.updatedAt.slice(0, 10)}`;
  }
  renderHeroShowcase();
  renderStats();
  renderChips();
  renderGrid();
  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderGrid();
  });
  document.getElementById('sortSelect').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderGrid();
  });
}

boot().catch((err) => {
  document.getElementById('modGrid').innerHTML = `<div style="padding:36px;color:var(--ink-2);">加载 catalog.json 失败：${esc(err.message)}</div>`;
});
