// Pulls the public repos for the GitHub user in site/data/portfolio.json and writes
// site/data/github.json, which the page falls back to when GitHub's live API isn't reachable.
// Runs in the deploy workflow (daily + on every push). Node 18+, no dependencies.
// If GitHub can't be reached, the existing file is kept so the deploy never breaks.
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../site/data/", import.meta.url);
const cfg = JSON.parse(await readFile(new URL("portfolio.json", root), "utf8"));
const user = process.env.GH_USER || cfg.github;

const headers = { Accept: "application/vnd.github+json", "User-Agent": "portfolio-sync" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

try {
  const res = await fetch(`https://api.github.com/users/${user}/repos?per_page=100&type=owner&sort=pushed`, { headers });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const repos = (await res.json()).map((r) => ({
    name: r.name,
    description: r.description,
    url: r.html_url,
    homepage: r.homepage || null,
    language: r.language,
    topics: r.topics || [],
    stars: r.stargazers_count,
    fork: r.fork,
    archived: r.archived,
    created_at: r.created_at,
    pushed_at: r.pushed_at,
  }));
  await writeFile(new URL("github.json", root), JSON.stringify({ user, synced_at: new Date().toISOString(), repos }, null, 2) + "\n");
  console.log(`Synced ${repos.length} repos for ${user}.`);
} catch (err) {
  console.warn(`::warning::GitHub sync skipped, keeping the previous github.json. ${err.message}`);
}
