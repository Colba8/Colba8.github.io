/* Зал «Театр теней» — экранный способ читать роман.
   Ни листа, ни полей, ни фолио: шкала по тексту, приборная полоса, дело и поиск. */
(() => {
  const SRC = 'data/';
  const $ = (s) => document.querySelector(s);
  const el = (t, c, txt) => { const n = document.createElement(t); if (c) n.className = c; if (txt != null) n.textContent = txt; return n; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const N = (v) => (v == null ? '' : v);
  /* ё и е — одна буква для поиска: в романе «ё» пишется везде, где нужно,
     но читатель ищет и «счёт», и «счёт». Замена 1:1, поэтому места совпадений
     в исходной строке не съезжают и подсветка остаётся точной. */
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е');
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  };

  let BOOK = null, FLAT = [], IDX = null, cache = {};
  let cur = 0, hitQ = '';
  const LS = 'teatr:zal:v1';
  const store = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } })();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch {} };

  const plane = $('#plane'), reader = $('#reader'), ruler = $('#ruler'), tip = $('#tip');
  const realEl = (s) => document.querySelector(s);

  /* ─────────── загрузка ─────────── */
  const load = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' → ' + r.status); return r.json(); });

  /* Если связь пропала, зал не должен остаться пустым: показываем выход. */
  function showLoadError(why) {
    reader.textContent = '';
    const box = el('div', 'loaderr');
    box.innerHTML =
      '<h1>Зал не открылся</h1>' +
      '<p>Текст романа не загрузился — похоже, пропала связь. Ничего не потеряно: ' +
      'роман целиком лежит в текстовом издании, по главам.</p>' +
      '<p class="le-t"><button id="btnRetry" type="button">Повторить</button> ' +
      '<a href="/zal/oglas/">читать по главам</a></p>' +
      (why ? '<p class="le-w">' + esc(String(why)) + '</p>' : '');
    reader.appendChild(box);
    const b = realEl('#btnRetry');
    if (b) b.addEventListener('click', () => location.reload());
    const bar = realEl('#barCase');
    if (bar) bar.textContent = 'связь потеряна';
    document.title = 'Зал не открылся — Театр теней';
  }

  function boot() {
    return load(SRC + 'book.json')
      .then((b) => {
        BOOK = b;
        FLAT = [];
        b.parts.forEach((p) => p.chapters.forEach((ch) => ch.scenes.forEach((sc, si) => {
          FLAT.push(Object.assign({}, sc, { ts: sc.ts, d: sc.d || '', p: sc.p || '',
                                            part: p, ch, si, i: FLAT.length }));
        })));
        buildRuler();
        applyFs();
        route();
      });
  }
  boot().catch(showLoadError);

  /* ─────────── индекс поиска ───────────
     Текст романа целиком — 1,1 МБ. Читателю он нужен, только когда он ищет,
     поэтому грузим его при первом открытии поиска, а не при входе в зал. */
  let idxP = null;
  function loadIndex() {
    if (!idxP) {
      idxP = load('search.json').then((idx) => {
        IDX = idx.scenes;
        IDX.forEach((s) => { s.xn = norm(s.x || ''); });   // нормализуем текст один раз
        return IDX;
      }).catch((e) => { idxP = null; throw e; });
    }
    return idxP;
  }

  addEventListener('hashchange', route);
  function route() {
    if (!FLAT.length) return;
    if (/^#\/fin\b/.test(location.hash || '')) return openFinal();
    const m = (location.hash || '').match(/#\/r\/(\d+)/);
    openScene(m ? Math.min(+m[1], FLAT.length - 1) : 0);
  }
  const go = (i, q) => { hitQ = q || ''; location.hash = `#/r/${Math.max(0, Math.min(i, FLAT.length - 1))}`; };
  const goFin = () => { location.hash = '#/fin'; };

  /* ─────────── шкала времени ─────────── */
  const d2ts = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1940, 0, 1)) / 86400000;
  const MONS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const pretty = (s) => {
    s = String(s || '').trim();
    let m;
    if ((m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/))) return `${+m[1]} ${MONS[+m[2] - 1]} ${m[3]}`;
    if ((m = s.match(/^(\d{2})-(\d{2})\.(\d{2})\.(\d{4})$/))) return `${+m[1]}–${+m[2]} ${MONS[+m[3] - 1]} ${m[4]}`;
    if ((m = s.match(/^(\d{2})\.(\d{2})-(\d{2})\.(\d{2})\.(\d{4})$/))) return `${+m[1]} ${MONS[+m[2] - 1]} — ${+m[3]} ${MONS[+m[4] - 1]} ${m[5]}`;
    if ((m = s.match(/^(\d{2})\.(\d{4})$/))) return `${MONS[+m[1] - 1]} ${m[2]}`;
    if ((m = s.match(/^(\d{4})$/))) return m[1];
    return s;
  };

  /* ─────────── шкала: линейна по тексту, от сцены 0 до сцены 120 ─────────── */
  let wired = false;
  function rulerY(i) {
    const n = FLAT.length;
    return 24 + (n > 1 ? i / (n - 1) : 0) * ((ruler.clientHeight || 700) - 48);
  }

  function buildRuler() {
    const firstOf = new Map();
    for (const f of FLAT) if (!firstOf.has(f.part)) firstOf.set(f.part, f);
    ruler.textContent = '';
    ruler.appendChild(el('div', 'rail'));
    ruler.appendChild(Object.assign(el('div', 'fill'), { id: 'railFill' }));

    // деления сцен: одна сцена — одно деление, без дат и без вылетов за шкалу
    const frag = document.createDocumentFragment();
    for (const f of FLAT) {
      const t = el('div', 'tick');
      t.style.top = Math.round(rulerY(f.i)) + 'px';
      t.dataset.i = f.i;
      frag.appendChild(t);
    }
    ruler.appendChild(frag);

    // границы частей: слева — номер части, справа от оси — год её начала.
    // год подписывается там, где он меняется: повторять «1947» четыре раза подряд — шум
    const GAP = 16;
    let lastPn = -1e9, lastYr = -1e9, lastYear = '';
    for (const p of BOOK.parts) {
      const first = firstOf.get(p);
      if (!first) continue;
      const y = Math.round(rulerY(first.i));
      const line = el('div', 'pb'); line.style.top = y + 'px';
      ruler.appendChild(line);
      if (y - lastPn >= GAP) {
        const num = el('div', 'pn', p.roman);
        num.style.top = y + 'px';
        num.dataset.roman = p.roman;
        num.title = `Часть ${p.roman} · ${p.title}`;
        ruler.appendChild(num);
        lastPn = y;
      }
      const yr = first.d ? String(first.d).slice(-4) : '';
      if (yr && yr !== lastYear && y - lastYr >= GAP) {
        const l = el('div', 'yrl', yr);
        l.style.top = y + 'px';
        l.dataset.roman = p.roman;
        l.title = `Часть ${p.roman} · ${p.title} · начинается в ${yr} году`;
        ruler.appendChild(l);
        lastYr = y;
      }
      if (yr) lastYear = yr;
    }

    if (FLAT[cur]) moveRuler(FLAT[cur]);
    if (wired) return;
    wired = true;
    ruler.addEventListener('mousemove', (e) => {
      const t = e.target.closest('.tick,.pb,.pn,.yrl');
      if (!t) return hideTip();
      if (t.dataset.i == null) {
        const p = BOOK.parts.find((x) => x.roman === t.dataset.roman);
        if (p) showTip(e, `<b>Часть ${p.roman}</b> · ${esc(p.title)}<br>${esc(p.dates || '')}`);
        return;
      }
      const f = FLAT[+t.dataset.i];
      showTip(e, `<b>Часть ${f.part.roman}</b> · глава ${f.ch.n} «${esc(f.ch.t)}»<br>${esc(f.t)}<br>` +
        `${esc(pretty(f.d) || '—')}${f.p ? ' · ' + esc(f.p) : ''}`);
    });
    ruler.addEventListener('mouseleave', hideTip);
    ruler.addEventListener('click', (e) => {
      const t = e.target.closest('.tick'); if (t) return go(+t.dataset.i);
      // клик в любом месте шкалы — ближайшая сцена
      const r = ruler.getBoundingClientRect();
      const n = FLAT.length;
      const k = Math.round(((e.clientY - r.top) - 24) / (((ruler.clientHeight || 700) - 48) || 1) * (n - 1));
      go(Math.max(0, Math.min(n - 1, k)));
    });
    addEventListener('resize', () => buildRuler());
  }
  function showTip(e, html) { tip.innerHTML = html; tip.classList.add('on'); tip.style.left = Math.min(e.clientX + 16, innerWidth - 310) + 'px'; tip.style.top = Math.max(8, e.clientY - 12) + 'px'; }
  function hideTip() { tip.classList.remove('on'); }

  function moveRuler(f) {
    const y = Math.round(rulerY(f.i));
    const fill = realEl('#railFill');
    if (fill) fill.style.height = Math.max(0, y - 24) + 'px';   // пройденная часть — тусклее маркера
    ruler.querySelectorAll('.tick.cur').forEach((x) => x.classList.remove('cur'));
    const t = ruler.querySelector(`.tick[data-i="${f.i}"]`); if (t) t.classList.add('cur');
  }

  /* ─────────── сцена ─────────── */
  async function openScene(i) {
    const f = FLAT[i]; if (!f) return;
    cur = i;
    $('#barCase').textContent = `Часть ${f.part.roman} · ${f.part.title}`;
    $('#prog').style.width = ((i + 1) / FLAT.length * 100).toFixed(2) + '%';
    document.title = `${f.t} — Театр теней`;
    moveRuler(f);
    let html = cache[f.file];
    if (!html) { cache[f.file] = html = await (await fetch(SRC + f.file)).text(); }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const art = doc.querySelector('.chapter-block') || doc.body;
    reader.textContent = '';
    const slate = el('div', 'slate');
    slate.innerHTML =
      '<div class="r1">' +
        `<span>Часть ${esc(f.part.roman)}</span>` +
        `<span class="ch">Глава ${esc(f.ch.n)}</span>` +
        (f.si === 0 ? '' : `<span class="ch ct">${esc(f.ch.t)}</span>`) +
        `<span class="ch">${f.si === 0 ? 'начало главы' : 'сцена ' + (f.si + 1)}</span></div>` +
      `<div class="r2"><h1>${esc(f.t)}</h1><span class="when">${esc(pretty(f.d) || '')}${f.p ? ' · ' + esc(f.p) : ''}</span></div>`;
    reader.appendChild(slate);

    const sub = art.querySelector('p.subhead');
    if (sub) {
      const addr = el('div', 'addr');
      const lines = sub.innerHTML.split(/<br\s*\/?>/i).map((x) => x.replace(/<[^>]+>/g, '').trim()).filter(Boolean);
      addr.innerHTML = `<span class="lbl">Адрес дела</span>${esc(lines.join(' · '))}`;
      reader.appendChild(addr);
    }
    for (const node of art.children) {
      if (node.tagName === 'P' && node.classList.contains('subhead')) continue;
      if (node.classList.contains('scenediv')) { reader.appendChild(el('div', 'seam')); continue; }
      if (node.classList.contains('document')) { reader.appendChild(docPanel(node)); continue; }
      const p = el('p', 'p'); p.innerHTML = node.innerHTML; reader.appendChild(p);
    }

    // куда идти дальше: влево — назад, вправо — продолжить, вверх — содержание
    const prev = FLAT[i - 1], next = FLAT[i + 1];
    const foot = el('nav', 'footnav');
    foot.innerHTML =
      '<div class="fn-r">' +
        '<button class="fn prev"' + (prev ? '' : ' disabled') + '>' +
          '<span class="ar">←</span><span class="lb">назад</span>' +
          '<span class="ti">' + (prev ? esc(prev.t) : 'начало романа') + '</span></button>' +
        '<button class="fn toc"><span class="ar">↑</span><span class="lb">содержание</span></button>' +
        '<button class="fn next">' +
          '<span class="ar">→</span><span class="lb">' + (next ? 'продолжить' : 'конец романа') + '</span>' +
          '<span class="ti">' + (next ? esc(next.t) : 'спасибо за чтение') + '</span></button>' +
      '</div>' +
      '<div class="fn-n">сцена ' + (i + 1) + ' из ' + FLAT.length + ' · конец сцены</div>';
    foot.querySelector('.prev').addEventListener('click', () => { if (prev) go(i - 1); });
    foot.querySelector('.next').addEventListener('click', () => { if (next) go(i + 1); else goFin(); });
    foot.querySelector('.toc').addEventListener('click', () => openPanel('toc'));
    reader.appendChild(foot);

    reader.parentElement.classList.remove('in');
    if (!hitQ) plane.scrollTop = 0;
    requestAnimationFrame(() => reader.parentElement.classList.add('in'));
    if (hitQ) highlight(hitQ);
  }

  /* ─────────── после романа: занавес, спасибо и «поделиться» ─────────── */
  function openFinal() {
    cur = FLAT.length - 1;
    hitQ = '';
    reader.textContent = '';
    realEl('#barCase').textContent = 'Конец романа';
    realEl('#prog').style.width = '100%';
    document.title = 'Конец романа — Театр теней';
    markEnd();
    const box = el('div', 'fin');
    box.innerHTML =
      '<div class="thread" aria-hidden="true"></div>' +
      '<h1 class="mk">Конец</h1>' +
      `<p class="sub">роман в восьми частях · ${FLAT.length} сцена · 1946–1949</p>` +
      '<p class="words">Спасибо за чтение. Дальше — только сам роман: ' +
        'его можно начать сначала или передать тому, кому он нужен.</p>' +
      '<div class="tools">' +
        '<button class="tool" id="btnShare">Поделиться</button>' +
        '<button class="tool" id="btnAgain">Начать сначала</button>' +
        '<button class="tool" id="btnLast">← К последней сцене</button>' +
      '</div>' +
      '<p class="note" id="finNote"></p>';
    reader.appendChild(box);
    realEl('#btnShare').addEventListener('click', share);
    realEl('#btnAgain').addEventListener('click', () => go(0));
    realEl('#btnLast').addEventListener('click', () => go(FLAT.length - 1));
    plane.scrollTop = 0;
    reader.parentElement.classList.remove('in');
    requestAnimationFrame(() => reader.parentElement.classList.add('in'));
  }

  /* заливка шкалы до конца, маркер снят */
  function markEnd() {
    const fill = realEl('#railFill');
    if (fill) fill.style.height = Math.max(0, (ruler.clientHeight || 700) - 48) + 'px';
    ruler.querySelectorAll('.tick.cur').forEach((x) => x.classList.remove('cur'));
  }

  async function share() {
    const url = location.origin + location.pathname;
    const note = realEl('#finNote');
    const say = (t) => { if (note) note.textContent = t; };
    if (navigator.share) {
      try { await navigator.share({ title: 'Театр теней — Дмитрий Ильин', text: 'Роман в восьми частях', url }); say('спасибо'); }
      catch (e) { /* человек закрыл окно — ничего не случилось */ }
      return;
    }
    try { await navigator.clipboard.writeText(url); say('ссылка скопирована: ' + url); }
    catch (e) { say(url); }
  }

  function docPanel(node) {
    const box = el('div', 'doc');
    const lines = [...node.querySelectorAll('.doc-line')];
    const head = lines.slice(0, 2).map((x) => x.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
    const b = el('div', 'doc-b');
    lines.forEach((l) => { const p = el('p'); p.innerHTML = l.innerHTML; b.appendChild(p); });
    const h = el('div', 'doc-h');
    h.innerHTML = `<span>Документ</span><span>${esc(head)}</span><span>читать полностью</span>`;
    box.append(h, b);
    box.addEventListener('click', () => {
      box.classList.toggle('open');
      h.querySelector('span:last-child').textContent = box.classList.contains('open') ? 'свернуть' : 'читать полностью';
    });
    return box;
  }

  /* ─────────── подсветка совпадений ─────────── */
  function highlight(q) {
    const needle = norm(q.trim()); if (needle.length < 2) return;
    const walk = document.createTreeWalker(reader, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('.slate') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
    let first = null;
    for (const n of nodes) {
      const low = norm(n.nodeValue);
      if (!low.includes(needle)) continue;
      const frag = document.createDocumentFragment(); let pos = 0, k;
      while ((k = low.indexOf(needle, pos)) !== -1) {
        frag.append(n.nodeValue.slice(pos, k));
        const m = el('mark', 'hit', n.nodeValue.slice(k, k + needle.length));
        if (!first) first = m;
        frag.append(m); pos = k + needle.length;
      }
      frag.append(n.nodeValue.slice(pos));
      n.parentNode.replaceChild(frag, n);
    }
    if (first) first.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  /* ─────────── панель ─────────── */
  const panel = realEl('#panel'), scrim = realEl('#scrim'), tabs = realEl('#tabs'), pbody = realEl('#pbody');
  let panelMode = null, tab = 'chrono';
  function closePanel() { panel.classList.remove('on'); scrim.classList.remove('on'); panelMode = null; }
  function openPanel(mode, t) {
    panelMode = mode; tab = t || 'chrono';
    panel.classList.add('on'); scrim.classList.add('on');
    drawPanel();
  }
  realEl('#btnClose').addEventListener('click', closePanel);
  scrim.addEventListener('click', closePanel);
  realEl('#btnToc').addEventListener('click', () => openPanel('toc'));
  realEl('#btnDeal').addEventListener('click', () => openPanel('deal', 'chrono'));
  realEl('#btnFind').addEventListener('click', () => openPanel('find'));

  function drawPanel() {
    const title = realEl('#panelTitle');
    tabs.innerHTML = ''; pbody.textContent = '';
    if (panelMode === 'find') {
      title.textContent = 'Поиск по роману';
      const q = el('input', 'q'); q.placeholder = 'слово, имя, место, гриф…'; q.value = store.q || '';
      pbody.appendChild(q);
      const out = el('div'); pbody.appendChild(out);
      const run = () => { store.q = q.value; save(); const my = ++resSeq; results(q.value, out, my); };
      q.addEventListener('input', run);
      setTimeout(() => q.focus(), 60);
      run();
      return;
    }
    if (panelMode === 'deal') {
      title.textContent = 'Дело';
      tabBtns([['chrono', 'Хронология'], ['geo', 'География'], ['parts', 'Части']]);
      return;
    }
    title.textContent = 'Содержание';
    BOOK.parts.forEach((p) => {
      pbody.appendChild(el('div', 'gh', `Часть ${p.roman} · ${p.title}${p.dates ? ' · ' + p.dates : ''}`));
      p.chapters.forEach((ch) => {
        const list = FLAT.filter((f) => f.part === p && f.ch === ch);
        if (!list.length) return;
        pbody.appendChild(el('div', 'gh sub', `Глава ${ch.n} · ${ch.t}`));
        list.forEach((f) => pbody.appendChild(sceneRow(f, `${esc(pretty(f.d) || '')}${f.p ? ' · ' + esc(f.p) : ''}`)));
      });
    });
    pbody.appendChild(el('div', 'gh', 'После романа'));
    const fin = el('div', 'row');
    fin.innerHTML = `<span class="k">${FLAT.length}</span><span class="t">Конец романа</span>` +
      `<span class="m">спасибо и «поделиться»</span>`;
    fin.addEventListener('click', () => { closePanel(); goFin(); });
    pbody.appendChild(fin);
  }
  function tabBtns(pairs) {
    tabs.innerHTML = '';
    pairs.forEach(([k, label]) => {
      const b = el('button', tab === k ? 'on' : '', label);
      b.addEventListener('click', () => { tab = k; drawPanel(); });
      tabs.appendChild(b);
    });
    if (tab === 'chrono') {
      const list = [...FLAT].sort((a, b) => (a.ts == null ? 0 : a.ts) - (b.ts == null ? 0 : b.ts));
      pbody.appendChild(rowsBlock('По времени действия', list, (f) => `${esc(pretty(f.d) || '—')}${f.p ? ' · ' + esc(f.p) : ''}`));
    } else if (tab === 'geo') {
      const by = new Map();
      FLAT.forEach((f) => { const k = f.p || '—'; if (!by.has(k)) by.set(k, []); by.get(k).push(f); });
      const g = el('div');
      [...by.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([place, list]) => {
        g.appendChild(el('div', 'gh', `${place} · ${list.length}`));
        list.forEach((f) => g.appendChild(sceneRow(f, `${esc(pretty(f.d) || '')}`)));
      });
      pbody.appendChild(g);
    } else {
      const g = el('div');
      BOOK.parts.forEach((p) => {
        const list = FLAT.filter((f) => f.part === p);
        g.appendChild(el('div', 'gh', `Часть ${p.roman} · ${p.title} · ${list.length} сцен · ${p.dates || ''}`));
        list.forEach((f) => g.appendChild(sceneRow(f, `${esc(pretty(f.d) || '')}`)));
      });
      pbody.appendChild(g);
    }
  }
  function rowsBlock(head, list, meta) {
    const g = el('div'); g.appendChild(el('div', 'gh', `${head} · ${list.length}`));
    list.forEach((f) => g.appendChild(sceneRow(f, meta(f))));
    return g;
  }
  function sceneRow(f, meta) {
    const r = el('div', 'row');
    r.innerHTML = `<span class="k">${f.i + 1}</span><span class="t">${esc(f.t)}</span><span class="m">${meta}</span>`;
    r.title = `${f.part.title} · глава ${f.ch.n} ${f.ch.t}`;
    r.addEventListener('click', () => { closePanel(); go(f.i); });
    return r;
  }

  /* ─────────── поиск ─────────── */
  const LIMIT = 120;
  let resSeq = 0;
  async function results(q, out, seq) {
    out.textContent = '';
    const needle = norm(q.trim());
    if (needle.length < 2) { out.appendChild(el('div', 'empty', 'Два знака и больше. Ищет по всему тексту: прозе, документам, шапкам сцен — и не различает «ё» и «е».')); return; }
    if (!IDX) {
      out.appendChild(el('div', 'empty', 'Готовлю поиск…'));
      try { await loadIndex(); } catch (e) {
        if (seq !== resSeq) return;
        out.textContent = '';
        out.appendChild(el('div', 'empty', 'Поиск не загрузился — проверьте связь и обновите страницу.'));
        return;
      }
      if (seq !== resSeq) return;
      out.textContent = '';
    }
    const hits = [];
    for (const s of IDX) {
      const low = s.xn != null ? s.xn : norm(s.x);
      const k = low.indexOf(needle);
      if (k === -1) continue;
      hits.push([s, k]);
    }
    if (!hits.length) { out.appendChild(el('div', 'empty', 'Ничего не найдено. Поиск идёт по всему тексту и не различает «ё» и «е».')); return; }
    const c = el('div', 'rcount');
    c.textContent = 'Найдено: ' + hits.length + ' ' + plural(hits.length, 'сцена', 'сцены', 'сцен') +
      (hits.length > LIMIT ? ' · показаны первые ' + LIMIT : '');
    out.appendChild(c);
    for (const [s, k] of hits.slice(0, LIMIT)) {
      const a = Math.max(0, k - 90), b = Math.min(s.x.length, k + needle.length + 150);
      const before = (a > 0 ? '…' : '') + s.x.slice(a, k);
      const mid = s.x.slice(k, k + needle.length);
      const after = s.x.slice(k + needle.length, b) + (b < s.x.length ? '…' : '');
      const d = el('div', 'res');
      d.innerHTML = `<div class="rh"><span class="n">${s.i + 1}</span><span>Часть ${esc(s.r)} · ${esc(s.ch)}</span>` +
        `<span>${esc(pretty(s.d) || '')}${s.p ? ' · ' + esc(s.p) : ''}</span></div>` +
        `<div class="rx">${esc(before)}<mark>${esc(mid)}</mark>${esc(after)}</div>`;
      d.addEventListener('click', () => { closePanel(); go(s.i, q); });
      out.appendChild(d);
    }
  }

  /* ─────────── размер текста, клавиши ─────────── */
  function applyFs() {
    document.documentElement.style.setProperty('--fs', (store.fs || 19.5) + 'px');
    document.documentElement.style.setProperty('--ui', (store.ui || 14) + 'px');
    document.documentElement.style.setProperty('--measure', (store.measure || 66) + 'ch');
  }
  /* ─────────── тема: тёмная и светлая, с запоминанием ─────────── */
  function applyTheme() {
    const light = store.theme === 'light';
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    const b = realEl('#btnTheme');
    if (b) {
      b.textContent = light ? '☾' : '☀';
      b.title = light ? 'тёмная тема (клавиша t)' : 'светлая тема (клавиша t)';
    }
  }
  const flipTheme = () => { store.theme = store.theme === 'light' ? 'dark' : 'light'; save(); applyTheme(); };
  realEl('#btnTheme').addEventListener('click', flipTheme);
  applyTheme();

  realEl('#btnPlus').addEventListener('click', () => {
    store.fs = Math.min(30, (store.fs || 19.5) + 0.5);
    store.ui = Math.min(17, (store.ui || 14) + 0.5);
    save(); applyFs();
  });
  realEl('#btnMinus').addEventListener('click', () => {
    store.fs = Math.max(14, (store.fs || 19.5) - 0.5);
    store.ui = Math.max(13, (store.ui || 14) - 0.5);
    save(); applyFs();
  });
  const narrower = () => { store.measure = Math.max(40, (store.measure || 66) - 6); save(); applyFs(); };
  const wider = () => { store.measure = Math.min(132, (store.measure || 66) + 6); save(); applyFs(); };
  realEl('#btnNarrow').addEventListener('click', narrower);
  realEl('#btnWide').addEventListener('click', wider);

  addEventListener('keydown', (e) => {
    const typing = e.target.tagName === 'INPUT';
    if (e.key === 'Escape') return closePanel();
    if (typing) return;
    const mod = e.ctrlKey || e.metaKey || e.altKey;
    /* поиск: «/» сам по себе либо Ctrl/Cmd+F — единственное сочетание с модификатором,
       которое зал забирает себе; остальные с Ctrl/Cmd/Alt отдаём браузеру (Ctrl+C — копирование) */
    if ((e.key === '/' && !mod) || (e.code === 'KeyF' && (e.ctrlKey || e.metaKey) && !e.altKey)) {
      e.preventDefault(); return openPanel('find');
    }
    if (mod) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); return go(cur + 1); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); return go(cur - 1); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return;
    /* буквенные подсказки — по физической клавише, иначе в русской раскладке
       те же клавиши дают с/в/е и подсказки не исполняются */
    if (e.code === 'KeyC') return openPanel('toc');
    if (e.code === 'KeyD') return openPanel('deal', 'chrono');
    if (e.code === 'KeyT') return flipTheme();
    if (e.key === '[') { e.preventDefault(); return narrower(); }
    if (e.key === ']') { e.preventDefault(); return wider(); }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); return realEl('#btnMinus').click(); }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); return realEl('#btnPlus').click(); }
  });
})();
