// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

async function save(data) {
  await mkdir(join(here, 'data'), { recursive: true });
  await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2));
  console.log(`Saved data for ${data.login}: ${data.calendar.total} contributions, ${data.repos} repos.`);
}

if (!token) {
  console.log('No GITHUB_TOKEN set: reading public pages instead (no private contributions).');
  try {
    await save(await fetchPublic(config.username));
  } catch (err) {
    console.log(`Could not read public data (${err.message}). The cards will use sample data.`);
  }
  process.exit(0);
}

/** Without a token: the public contribution graph page plus the public REST API. */
async function fetchPublic(login) {
  const headers = { 'User-Agent': 'profile-cards', Accept: 'application/vnd.github+json' };
  const get = async (url, json = true) => {
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`${res.status} from ${url}`);
    return json ? res.json() : res.text();
  };

  const html = await get(`https://github.com/users/${login}/contributions`, false);
  const tips = {};
  for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = m[2].match(/^(\d[\d,]*) contribution/);
    tips[m[1]] = n ? Number(n[1].replace(/,/g, '')) : 0;
  }
  const days = [...html.matchAll(/data-date="(\d{4}-\d{2}-\d{2})" id="([^"]+)"/g)]
    .map((m) => ({ date: m[1], count: tips[m[2]] ?? 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) throw new Error('no contribution days found');

  const user = await get(`https://api.github.com/users/${login}`);
  const repos = (await get(`https://api.github.com/users/${login}/repos?per_page=100&type=owner`)).filter((r) => !r.fork);
  const languages = {};
  for (const repo of repos) {
    for (const [name, size] of Object.entries(await get(repo.languages_url))) {
      languages[name] ??= { size: 0 };
      languages[name].size += size;
    }
  }
  const count = async (q, kind = 'issues') =>
    (await get(`https://api.github.com/search/${kind}?q=${encodeURIComponent(q)}&per_page=1`)).total_count;

  return {
    fetchedAt: new Date().toISOString(),
    source: 'public',
    login: user.login,
    followers: user.followers,
    commits: await count(`author:${login}`, 'commits'),
    pullRequests: await count(`author:${login} type:pr`),
    issues: await count(`author:${login} type:issue`),
    stars: repos.reduce((n, r) => n + r.stargazers_count, 0),
    repos: repos.length,
    languages,
    calendar: { total: days.reduce((n, d) => n + d.count, 0), days },
  };
}

const query = `
query($login: String!, $cursor: String) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100, after: $cursor) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

async function gql(variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const body = await res.json();
  if (body.errors) throw new Error(JSON.stringify(body.errors));
  return body.data.user;
}

let user;
const repos = [];
let cursor = null;
do {
  const page = await gql({ login: config.username, cursor });
  user ??= page;
  repos.push(...page.repositories.nodes);
  cursor = page.repositories.pageInfo.hasNextPage ? page.repositories.pageInfo.endCursor : null;
} while (cursor);

const languages = {};
for (const repo of repos) {
  for (const { size, node } of repo.languages.edges) {
    languages[node.name] ??= { size: 0, color: node.color };
    languages[node.name].size += size;
  }
}

const cc = user.contributionsCollection;
const data = {
  fetchedAt: new Date().toISOString(),
  login: user.login,
  followers: user.followers.totalCount,
  commits: cc.totalCommitContributions + cc.restrictedContributionsCount,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
  repos: user.repositories.totalCount,
  languages,
  calendar: {
    total: cc.contributionCalendar.totalContributions,
    days: cc.contributionCalendar.weeks.flatMap((w) =>
      w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
    ),
  },
};

await save(data);
