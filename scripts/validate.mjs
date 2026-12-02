// Проверка данных дайджеста: node scripts/validate.mjs
// Запускается в CI на каждый pull request и перед деплоем.
import { readFileSync, readdirSync } from "node:fs";

const STATUSES = ["in_force", "adopted", "project", "bill", "discussion", "info", "none"];
const PRIORITIES = ["action", "monitor", "info"];
const ITEM_FIELDS = ["title", "status", "priority", "stage", "happened", "impact", "timing", "sources"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const read = (p) => JSON.parse(readFileSync(p, "utf8"));

const sections = read("data/sections.json");
const sectionIds = sections.map((s) => s.id);
const index = read("data/index.json");
const files = readdirSync("data/issues").filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));

for (const id of index.issues) if (!files.includes(id)) err("data/index.json", `выпуск ${id} указан, но файла data/issues/${id}.json нет`);
for (const id of files) if (!index.issues.includes(id)) err("data/index.json", `файл data/issues/${id}.json не добавлен в список issues`);
if (new Set(index.issues).size !== index.issues.length) err("data/index.json", "дубликаты в issues");

for (const id of files) {
  const where = `data/issues/${id}.json`;
  let d;
  try { d = read(where); } catch (e) { err(where, "невалидный JSON: " + e.message); continue; }
  if (!/^\d{4}-\d{2}$/.test(id)) err(where, "имя файла должно быть YYYY-MM");
  if (d.id !== id) err(where, `id "${d.id}" не совпадает с именем файла`);
  for (const k of ["title", "summary"]) if (!d[k] || typeof d[k] !== "string") err(where, `нет поля ${k}`);
  if (!ISO.test(d.period?.from || "") || !ISO.test(d.period?.to || "")) err(where, "period.from / period.to должны быть YYYY-MM-DD");
  if (!ISO.test(d.cutoff || "")) err(where, "cutoff должен быть YYYY-MM-DD");
  for (const p of PRIORITIES) if (d.priorities && !Array.isArray(d.priorities[p] || [])) err(where, `priorities.${p} должен быть массивом`);
  (d.watchlist || []).forEach((w, i) => {
    for (const k of ["initiative", "what", "action"]) if (!w[k]) err(where, `watchlist[${i}] нет поля ${k}`);
    if (w.section && !sectionIds.includes(w.section)) err(where, `watchlist[${i}].section "${w.section}" неизвестен`);
  });
  (d.keyDates || []).forEach((k, i) => {
    if (!ISO.test(k.date || "")) err(where, `keyDates[${i}].date должен быть YYYY-MM-DD`);
    if (!k.label) err(where, `keyDates[${i}] нет label`);
    if (k.section && !sectionIds.includes(k.section)) err(where, `keyDates[${i}].section "${k.section}" неизвестен`);
  });
  for (const sid of Object.keys(d.sections || {})) if (!sectionIds.includes(sid)) err(where, `неизвестный раздел "${sid}"`);
  for (const sid of sectionIds) {
    const sec = d.sections?.[sid];
    if (!sec) { err(where, `нет раздела "${sid}" (если изменений нет — "items": [] и "note")`); continue; }
    (sec.items || []).forEach((it, i) => {
      const w = `${where} › ${sid}[${i}]`;
      for (const k of ITEM_FIELDS) if (it[k] == null || it[k] === "") err(w, `нет поля ${k}`);
      if ("action" in it) err(w, "поле action («Рекомендуемое действие») больше не используется — удалите его");
      if (it.status && !STATUSES.includes(it.status)) err(w, `status "${it.status}" — допустимо: ${STATUSES.join(", ")}`);
      if (it.priority && !PRIORITIES.includes(it.priority)) err(w, `priority "${it.priority}" — допустимо: ${PRIORITIES.join(", ")}`);
      (it.sources || []).forEach((s, j) => {
        if (!s.label) err(w, `sources[${j}] нет label`);
        if (!/^https?:\/\//.test(s.url || "")) err(w, `sources[${j}].url должен начинаться с http(s)://`);
      });
    });
  }
}

if (errors.length) {
  console.error(`Найдено ошибок: ${errors.length}\n- ` + errors.join("\n- "));
  process.exit(1);
}
console.log(`OK: выпусков ${files.length}, разделов ${sectionIds.length}`);
