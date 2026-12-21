// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits cleanly (the cards then use sample data).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set, so no data was fetched. The cards will show sample data.');
  process.exit(0);
}

async function graphql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub API answered ${res.status}: ${await res.text()}`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
  return body.data;
}

const USER_QUERY = `
query ($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const REPO_QUERY = `
query ($login: String!, $after: String) {
  user(login: $login) {
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100, after: $after) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

const login = config.username;
const { user } = await graphql(USER_QUERY, { login });
if (!user) throw new Error(`No GitHub user called ${login}.`);

let after = null;
let repoCount = 0;
let stars = 0;
const languages = new Map();
do {
  const data = await graphql(REPO_QUERY, { login, after });
  const repos = data.user.repositories;
  repoCount = repos.totalCount;
  for (const repo of repos.nodes) {
    stars += repo.stargazerCount;
    for (const edge of repo.languages.edges) {
      const prev = languages.get(edge.node.name) ?? { name: edge.node.name, color: edge.node.color, size: 0 };
      prev.size += edge.size;
      languages.set(edge.node.name, prev);
    }
  }
  after = repos.pageInfo.hasNextPage ? repos.pageInfo.endCursor : null;
} while (after);

const days = user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const out = {
  fetchedAt: new Date().toISOString(),
  login,
  followers: user.followers.totalCount,
  commits: user.contributionsCollection.totalCommitContributions,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars,
  repos: repoCount,
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
  calendar: {
    total: user.contributionsCollection.contributionCalendar.totalContributions,
    days: days.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0 })),
  },
};

const file = join(here, 'data', 'github.json');
await mkdir(dirname(file), { recursive: true });
await writeFile(file, JSON.stringify(out, null, 2));
console.log(`Saved ${file}: ${out.commits} commits, ${out.repos} repos, ${out.stars} stars, ${days.length} days.`);
