// Loads fetched GitHub data, or builds clearly labelled sample data when there is none.
import { readFile } from 'node:fs/promises';
import { rng } from './svg.mjs';

export async function loadData(file, username) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    return { ...data, sample: false };
  } catch {
    return sampleData(username);
  }
}

function sampleData(username) {
  const rand = rng(username + ':sample');
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());
  const days = [];
  for (let d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const busy = rand();
    const count = busy < 0.42 ? 0 : Math.floor(rand() * (busy > 0.9 ? 14 : 6)) + 1;
    days.push({ date: d.toISOString().slice(0, 10), count });
  }
  // A visible streak so the streak animation has something to show.
  const s = Math.floor(days.length * 0.55);
  for (let i = s; i < s + 23; i++) days[i].count ||= 1 + Math.floor(rand() * 5);
  const total = days.reduce((n, d) => n + d.count, 0);
  return {
    sample: true,
    login: username,
    commits: Math.round(total * 0.82),
    pullRequests: 14,
    issues: 6,
    stars: 9,
    repos: 7,
    followers: 6,
    languages: {
      JavaScript: { size: 48000 },
      Python: { size: 21000 },
      Java: { size: 17000 },
      HTML: { size: 12000 },
      CSS: { size: 7000 },
      Shell: { size: 900 },
    },
    calendar: { total, days },
  };
}

/** Language shares as whole percents that add up to 100 (top five plus Other). */
export function languageShares(languages) {
  const list = Object.entries(languages)
    .map(([name, v]) => ({ name, size: v.size }))
    .filter((l) => l.size > 0)
    .sort((a, b) => b.size - a.size);
  if (!list.length) return [];
  const top = list.slice(0, 5);
  const rest = list.slice(5).reduce((n, l) => n + l.size, 0);
  if (rest) top.push({ name: 'Other', size: rest });
  const total = top.reduce((n, l) => n + l.size, 0);
  const exact = top.map((l) => (l.size / total) * 100);
  const pct = exact.map(Math.floor);
  let left = 100 - pct.reduce((a, b) => a + b, 0);
  exact
    .map((v, i) => [v - Math.floor(v), i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => left-- > 0 && pct[i]++);
  return top.map((l, i) => ({ name: l.name, pct: pct[i] })).filter((l) => l.pct > 0);
}

/** Longest and current streaks from a list of { date, count } days. */
export function streaks(days) {
  let longest = { len: 0, start: null, end: null, from: -1 };
  let run = 0;
  days.forEach((d, i) => {
    run = d.count > 0 ? run + 1 : 0;
    if (run > longest.len) longest = { len: run, start: days[i - run + 1].date, end: d.date, from: i - run + 1 };
  });
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today can still be empty
  let len = 0;
  while (i - len >= 0 && days[i - len].count > 0) len++;
  const current = len ? { len, start: days[i - len + 1].date, end: days[i].date } : { len: 0 };
  return { longest, current };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (date) => MONTHS[Number(date.slice(5, 7)) - 1];
export const shortDate = (date) => `${monthName(date)} ${Number(date.slice(8, 10))}`;
export const fullDate = (date) => `${shortDate(date)}, ${date.slice(0, 4)}`;

export function compact(n) {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}
