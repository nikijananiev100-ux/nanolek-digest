/* Законодательный дайджест Нанолек — статическое приложение без сборки.
 * Данные: data/index.json (список выпусков), data/sections.json (5 постоянных разделов),
 * data/issues/<YYYY-MM>.json (один выпуск).
 * Маршруты: #/ · #/issue/<id> · #/issue/<id>/<section>[/<n>] · #/search?q=… · #/archive
 */
(function () {
  "use strict";

  const STATUS = {
    in_force: "Действует",
    adopted: "Принят, не вступил",
    project: "Проект",
    bill: "Законопроект",
    discussion: "Обсуждение",
    info: "Информационно",
    none: "Изменений нет",
  };
  const PRIORITY = {
    action: "Требует действия",
    monitor: "Нужен мониторинг",
    info: "Информационно",
  };
  const FIELDS = [
    ["stage", "Инициатива и стадия"],
    ["happened", "Что произошло"],
    ["impact", "Значение для Нанолек"],
    ["timing", "Сроки"],
    ["action", "Рекомендуемое действие"],
  ];
  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];

  const state = { index: null, sections: null, issues: new Map() };
  const view = document.getElementById("view");
  const searchInput = document.getElementById("searchInput");

  // ---------- utils ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
  const fmtDate = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}.${m}.${y}`;
  };
  const issueTitle = (id) => {
    const [y, m] = id.split("-");
    return `${MONTHS[Number(m) - 1]} ${y}`;
  };
  const todayISO = () => new Date().toISOString().slice(0, 10);

  async function getJSON(path) {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }
  async function loadBase() {
    if (state.index) return;
    const [index, sections] = await Promise.all([getJSON("data/index.json"), getJSON("data/sections.json")]);
    index.issues.sort().reverse(); // новые сверху
    state.index = index;
    state.sections = sections;
  }
  async function loadIssue(id) {
    if (!state.issues.has(id)) state.issues.set(id, await getJSON(`data/issues/${id}.json`));
    return state.issues.get(id);
  }
  const loadAll = () => Promise.all(state.index.issues.map(loadIssue));
  const sectionById = (id) => state.sections.find((s) => s.id === id);
  const itemsOf = (issue, sid) => (issue.sections?.[sid]?.items) || [];

  // ---------- search (морфология — лёгкий стемминг для русского) ----------
  const norm = (s) => String(s ?? "").toLowerCase().replace(/ё/g, "е");
  const ENDINGS = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|ией|ия|ие|ии|ий|ый|ой|ая|яя|ое|ее|ые|ых|их|ом|ем|ам|ям|ах|ях|ую|юю|ов|ев|ей|а|я|ы|и|е|у|ю|о|ь)$/;
  function stem(w) {
    if (w.length < 5 || /\d/.test(w)) return w;
    const s = w.replace(ENDINGS, "");
    return s.length >= 4 ? s : w.slice(0, 4);
  }
  function parseQuery(q) {
    return norm(q).replace(/[«»"(),;:!?]/g, " ").split(/\s+/).filter(Boolean)
      .map((w) => w.replace(/^№$/, "")).filter(Boolean).map(stem);
  }
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function highlight(text, terms) {
    text = String(text ?? "");
    if (!terms.length) return esc(text);
    // ищем по нормализованной копии, подсвечиваем оригинал (длины совпадают: ё→е)
    const n = norm(text);
    const re = new RegExp(terms.map(reEsc).join("|"), "g");
    let out = "", last = 0, m;
    while ((m = re.exec(n))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      out += esc(text.slice(last, m.index)) + "<mark>" + esc(text.slice(m.index, m.index + m[0].length)) + "</mark>";
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  function snippet(text, terms, len = 220) {
    const n = norm(text);
    let pos = -1;
    for (const t of terms) { const p = n.indexOf(t); if (p >= 0 && (pos < 0 || p < pos)) pos = p; }
    if (pos < 0 || text.length <= len) return text.length > len ? text.slice(0, len) + "…" : text;
    const start = Math.max(0, pos - 70);
    const s = text.slice(start, start + len);
    return (start > 0 ? "…" : "") + s + (start + len < text.length ? "…" : "");
  }

  function buildDocs(issue) {
    const docs = [];
    docs.push({ issue: issue.id, kind: "summary", section: null, title: "Коротко для решения", status: null,
      href: `#/issue/${issue.id}`, fields: [["Сводка", issue.summary]] });
    (issue.watchlist || []).forEach((w) => docs.push({ issue: issue.id, kind: "watch", section: w.section, title: w.initiative, status: null,
      href: `#/issue/${issue.id}`, fields: [["На контроле", w.what], ["Действие", w.action]] }));
    for (const sec of state.sections) {
      itemsOf(issue, sec.id).forEach((it, i) => docs.push({
        issue: issue.id, kind: "item", section: sec.id, title: it.title, status: it.status, priority: it.priority,
        href: `#/issue/${issue.id}/${sec.id}/${i}`,
        fields: FIELDS.map(([k, label]) => [label, it[k]]).concat([["Источники", (it.sources || []).map((s) => s.label + " " + s.url).join(" ")]]),
      }));
    }
    return docs;
  }

  function runSearch(q, filters) {
    const terms = parseQuery(q);
    if (!terms.length) return { terms, hits: [] };
    const hits = [];
    for (const id of state.index.issues) {
      const issue = state.issues.get(id);
      if (!issue) continue;
      for (const d of buildDocs(issue)) {
        if (filters.section && d.section !== filters.section) continue;
        if (filters.status && d.status !== filters.status) continue;
        if (filters.kind === "items" && d.kind !== "item") continue;
        const hay = norm(d.title + " " + d.fields.map((f) => f[1]).join(" "));
        if (!terms.every((t) => hay.includes(t))) continue;
        const nt = norm(d.title);
        let score = terms.filter((t) => nt.includes(t)).length * 5 + (d.kind === "item" ? 2 : 0);
        for (const t of terms) score += hay.split(t).length - 1;
        const best = d.fields.find(([, v]) => terms.some((t) => norm(v).includes(t))) || d.fields[0];
        hits.push({ d, score, field: best });
      }
    }
    hits.sort((a, b) => (b.d.issue.localeCompare(a.d.issue)) || (b.score - a.score));
    return { terms, hits };
  }

  // ---------- render helpers ----------
  const chip = (cls, text) => `<span class="chip chip--${cls}">${esc(text)}</span>`;
  const statusChip = (s) => (s ? chip(s, STATUS[s] || s) : "");
  const prioChip = (p) => (p ? `<span class="chip chip--prio chip--prio-${p}">${esc(PRIORITY[p] || p)}</span>` : "");

  function issueSelect(current) {
    return `<select class="select" id="issueSelect" aria-label="Выпуск">${state.index.issues
      .map((id) => `<option value="${id}"${id === current ? " selected" : ""}>Выпуск: ${esc(issueTitle(id))}</option>`).join("")}</select>`;
  }

  function heroHTML(issue) {
    return `<section class="hero">
      <div>
        <div class="eyebrow">Законодательный дайджест · что меняется для бизнеса Нанолек</div>
        <h1>Выпуск <span>${esc(issue.title || issueTitle(issue.id))}</span></h1>
        <div class="hero__meta">
          <span>Период: <b>${fmtDate(issue.period?.from)}–${fmtDate(issue.period?.to)}</b></span>
          <span>Дата среза: <b>${fmtDate(issue.cutoff)}</b></span>
        </div>
      </div>
      <div class="hero__tools">
        ${issueSelect(issue.id)}
        <button class="btn btn--primary" id="printBtn" type="button">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/></svg>
          Скачать PDF
        </button>
      </div>
    </section>`;
  }

  function tabsHTML(issue, active) {
    const tabs = [`<a class="tab" href="#/issue/${issue.id}"${!active ? ' aria-current="page"' : ""}>Сводка</a>`];
    for (const s of state.sections) {
      const n = itemsOf(issue, s.id).length;
      tabs.push(`<a class="tab" href="#/issue/${issue.id}/${s.id}"${active === s.id ? ' aria-current="page"' : ""}>${esc(s.title)}<span class="tab__count">${n}</span></a>`);
    }
    return `<nav class="tabs" aria-label="Разделы выпуска">${tabs.join("")}</nav>`;
  }

  function summaryHTML(issue) {
    const p = issue.priorities || {};
    const col = (k, title) => `<div class="prio__col prio__col--${k}"><h3>${title}</h3>${
      (p[k] || []).length ? `<ul>${p[k].map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="empty">—</p>`}</div>`;
    const today = todayISO();
    const soonLimit = new Date(Date.now() + 1000 * 60 * 60 * 24 * 120).toISOString().slice(0, 10);
    const dates = (issue.keyDates || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const watch = issue.watchlist || [];

    return `
      <section><div class="eyebrow" style="margin-bottom:10px">Коротко для решения</div><div class="lead">${esc(issue.summary)}</div></section>

      <section class="block"><h2>Приоритеты выпуска</h2><div class="prio">
        ${col("action", "Требует действия")}${col("monitor", "Нужен мониторинг")}${col("info", "Информационно")}
      </div></section>

      ${watch.length ? `<section class="block"><h2>На контроле</h2><div class="table-wrap"><table>
        <thead><tr><th>Инициатива</th><th>Что важно</th><th>Срок / действие</th></tr></thead>
        <tbody>${watch.map((w) => `<tr>
          <td data-label="Инициатива">${w.section ? `<a href="#/issue/${issue.id}/${esc(w.section)}">${esc(w.initiative)}</a>` : esc(w.initiative)}</td>
          <td data-label="Что важно">${esc(w.what)}</td>
          <td data-label="Срок / действие">${esc(w.action)}</td></tr>`).join("")}</tbody></table></div></section>` : ""}

      ${dates.length ? `<section class="block"><h2>Ключевые даты</h2><ul class="dates">${dates.map((d) => {
        const cls = d.date < today ? "past" : d.date <= soonLimit ? "soon" : "";
        const sec = d.section && sectionById(d.section);
        return `<li class="${cls}"><time datetime="${esc(d.date)}">${fmtDate(d.date)}</time><div>${
          sec ? `<a href="#/issue/${issue.id}/${sec.id}">${esc(d.label)}</a>` : esc(d.label)}${sec ? `<small>${esc(sec.title)}</small>` : ""}</div></li>`;
      }).join("")}</ul></section>` : ""}

      <section class="block"><h2>Разделы выпуска</h2><div class="overview">${state.sections.map((s) => {
        const items = itemsOf(issue, s.id);
        const statuses = [...new Set(items.map((i) => i.status))];
        return `<a class="ov" href="#/issue/${issue.id}/${s.id}"><h3>${esc(s.title)}</h3><p>${
          items.length ? items.map((i) => esc(i.title)).join(" · ") : "Изменений за период не выявлено"}</p>
          <div class="ov__chips">${statuses.map(statusChip).join("")}</div></a>`;
      }).join("")}</div></section>`;
  }

  function cardHTML(it, idx, terms = []) {
    const h = (t) => highlight(t, terms);
    return `<article class="card card--${esc(it.priority || "info")}" id="item-${idx}">
      <div class="card__head"><h3>${h(it.title)}</h3><div class="chips">${statusChip(it.status)}${prioChip(it.priority)}</div></div>
      <dl class="fields">
        ${FIELDS.filter(([k]) => it[k]).map(([k, label]) => `<div class="field field--${k}"><dt>${label}</dt><dd>${h(it[k])}</dd></div>`).join("")}
        ${(it.sources || []).length ? `<div class="field"><dt>Источники</dt><dd><ul class="sources">${it.sources.map((s) =>
          `<li><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a></li>`).join("")}</ul></dd></div>` : ""}
      </dl></article>`;
  }

  function sectionHTML(issue, sid) {
    const sec = sectionById(sid);
    const items = itemsOf(issue, sid);
    const note = issue.sections?.[sid]?.note;
    return `<div class="section-head"><h2>${esc(sec.title)}</h2><p>${esc(sec.subtitle)}</p></div>
      ${note ? `<div class="note" style="margin-bottom:20px">${esc(note)}</div>` : ""}
      ${items.length ? `<div class="cards">${items.map((it, i) => cardHTML(it, i)).join("")}</div>`
        : (!note ? `<div class="note">За период ${fmtDate(issue.period?.from)}–${fmtDate(issue.period?.to)} изменений по разделу не выявлено.</div>` : "")}`;
  }

  // ---------- views ----------
  async function renderIssue(id, sid, itemIdx) {
    await loadBase();
    if (!id) id = state.index.issues[0];
    if (!state.index.issues.includes(id)) return renderNotFound();
    if (sid && !sectionById(sid)) sid = null;
    const issue = await loadIssue(id);
    document.title = `${sid ? sectionById(sid).title + " · " : ""}Выпуск ${issue.title} · Дайджест Нанолек`;
    view.innerHTML = heroHTML(issue) + tabsHTML(issue, sid) + (sid ? sectionHTML(issue, sid) : summaryHTML(issue));
    document.getElementById("issueSelect").addEventListener("change", (e) => {
      location.hash = `#/issue/${e.target.value}${sid ? "/" + sid : ""}`;
    });
    document.getElementById("printBtn").addEventListener("click", () => printIssue(issue));
    if (itemIdx != null) {
      const el = document.getElementById(`item-${itemIdx}`);
      if (el) { el.scrollIntoView({ block: "start" }); el.classList.add("flash"); }
    }
  }

  const searchState = { section: "", status: "", kind: "" };
  async function renderSearch(q) {
    await loadBase();
    searchInput.value = q;
    document.title = `Поиск: ${q} · Дайджест Нанолек`;
    view.innerHTML = `<div class="search-head"><h1>Поиск по всем выпускам</h1><p>Загрузка выпусков…</p></div>`;
    await loadAll();
    const draw = () => {
      const { terms, hits } = runSearch(q, searchState);
      const btn = (key, val, label) => `<button type="button" class="fchip" data-k="${key}" data-v="${val}" aria-pressed="${searchState[key] === val}">${esc(label)}</button>`;
      const months = new Set(hits.map((h) => h.d.issue));
      view.innerHTML = `
        <div class="search-head"><h1>«${esc(q)}»</h1>
        <p>${hits.length ? `Найдено: ${hits.length} · в выпусках: ${months.size} из ${state.index.issues.length}` : "Ничего не найдено"}</p></div>
        <div class="filters" role="group" aria-label="Раздел">
          ${btn("section", "", "Все разделы")}${state.sections.map((s) => btn("section", s.id, s.title)).join("")}
        </div>
        <div class="filters" role="group" aria-label="Статус">
          ${btn("status", "", "Любой статус")}${Object.keys(STATUS).filter((k) => k !== "none").map((k) => btn("status", k, STATUS[k])).join("")}
          <span class="filters__sep"></span>${btn("kind", "items", "Только инициативы")}
        </div>
        ${!hits.length ? `<p class="hint">Совет: ищите по номеру акта («1556»), аббревиатуре («МДЛП», «GMP») или короткому слову («маркиров»). ${
          searchState.section || searchState.status || searchState.kind ? `<button type="button" id="resetF">Сбросить фильтры</button>` : ""}</p>` : ""}
        <div class="results">${hits.map(({ d, field }) => {
          const sec = d.section && sectionById(d.section);
          return `<a class="result" href="${d.href}">
            <div class="result__meta"><b>${esc(issueTitle(d.issue))}</b>${sec ? `<span>${esc(sec.title)}</span>` : ""}${statusChip(d.status)}${prioChip(d.priority)}</div>
            <h3>${highlight(d.title, terms)}</h3>
            <p><span class="result__field">${esc(field[0])}: </span>${highlight(snippet(field[1] || "", terms), terms)}</p></a>`;
        }).join("")}</div>`;
      view.querySelectorAll(".fchip").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.k, v = b.dataset.v;
        searchState[k] = searchState[k] === v && k === "kind" ? "" : v;
        draw();
      }));
      const r = document.getElementById("resetF");
      if (r) r.addEventListener("click", () => { searchState.section = searchState.status = searchState.kind = ""; draw(); });
    };
    draw();
  }

  async function renderArchive() {
    await loadBase();
    document.title = "Архив выпусков · Дайджест Нанолек";
    await loadAll();
    view.innerHTML = `<div class="search-head"><h1>Архив выпусков</h1><p>Все выпуски дайджеста. Для поиска по ключевым словам во всех месяцах используйте строку поиска вверху.</p></div>
      <div class="archive">${state.index.issues.map((id) => {
        const is = state.issues.get(id);
        const n = state.sections.reduce((a, s) => a + itemsOf(is, s.id).length, 0);
        return `<a class="arch" href="#/issue/${id}"><h2>${esc(is.title || issueTitle(id))}</h2>
          <div class="arch__meta">Период ${fmtDate(is.period?.from)}–${fmtDate(is.period?.to)} · инициатив: ${n}</div><p>${esc(is.summary)}</p></a>`;
      }).join("")}</div>`;
  }

  function renderNotFound() {
    view.innerHTML = `<div class="note">Страница не найдена. <a href="#/">Открыть последний выпуск</a></div>`;
  }

  function printIssue(issue) {
    const root = document.getElementById("printRoot");
    root.innerHTML = `<div class="wrap">
      <div class="p-cover"><div class="eyebrow">Законодательный дайджест</div><h1 style="font-size:26pt;margin:6px 0">Что меняется для бизнеса Нанолек</h1>
      <div>Выпуск: <b>${esc(issue.title)}</b> · Период: <b>${fmtDate(issue.period?.from)}–${fmtDate(issue.period?.to)}</b> · Дата среза: ${fmtDate(issue.cutoff)}</div></div>
      ${summaryHTML(issue).replace(/<section class="block"><h2>Разделы выпуска[\s\S]*$/, "")}
      ${state.sections.map((s) => `<div class="p-section">${sectionHTML(issue, s.id)}</div>`).join("")}</div>`;
    const prev = document.title;
    document.title = `Дайджест Нанолек — ${issue.title}`;
    window.print();
    document.title = prev;
  }

  // ---------- router ----------
  async function route() {
    const h = location.hash.replace(/^#\/?/, "");
    document.querySelectorAll("[data-nav]").forEach((a) => a.removeAttribute("aria-current"));
    try {
      if (h.startsWith("search")) {
        const q = new URLSearchParams(h.split("?")[1] || "").get("q") || "";
        return q.trim() ? await renderSearch(q) : (location.hash = "#/");
      }
      searchInput.value = "";
      if (h === "archive") {
        document.querySelector('[data-nav="archive"]').setAttribute("aria-current", "page");
        return await renderArchive();
      }
      const parts = h.split("/").filter(Boolean);
      if (!parts.length) return await renderIssue(null);
      if (parts[0] === "issue") return await renderIssue(parts[1], parts[2], parts[3] != null ? Number(parts[3]) : null);
      return renderNotFound();
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="note">Не удалось загрузить данные (${esc(e.message)}).</div>`;
    } finally {
      if (!/\/\d+$/.test(h)) window.scrollTo(0, 0);
    }
  }

  document.getElementById("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
  });
  window.addEventListener("hashchange", route);
  route();
})();
