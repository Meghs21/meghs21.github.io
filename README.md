# meghs21.github.io: The Paper Gun

One page, plain HTML/CSS/JS, no build step. The site lives in `site/`.

## How it keeps itself updated

| You do this | The page does this |
|---|---|
| Push a new public repo to github.com/Meghs21 | It shows up as a new slip (marked "New") under **Work**, with its description, language, and Live link (from the repo's *Website* field) |
| Edit a repo's description or website on GitHub | The slip's text and Live link change to match |
| Add the topic `portfolio` to a repo | It moves to the front of the new-repo slips |
| Add the topic `hide-from-portfolio`, or list the repo in `hide_repos` | It stays off the page |
| Want a hand-written write-up | Add an entry to `site/data/portfolio.json` with `"repo": "<repo-name>"`, and it replaces the auto slip |

Two layers:
1. **In the browser:** each visit asks GitHub's public API for the latest repos (cached for 30 minutes), so changes show up right away.
2. **Fallback:** `.github/workflows/deploy.yml` runs `scripts/sync-github.mjs` on every push **and every day at 02:23 UTC**, baking the repo list into `site/data/github.json`. If GitHub's API is down or rate-limited for a visitor, the page uses this copy.
   For an instant rebuild: Actions → "Sync GitHub projects & deploy" → Run workflow.

## Editing content
Everything lives in `site/data/portfolio.json`:
- `slips`: the gun's slips. The `work` ones also become the project cards (optional `image`, `video`, `impact`, `stack`, `pipeline`, `period`).
- `experience`, `wins`, `team_projects`, `about`, `skills`: the sections below the hero.

Add an entry to any list and it appears on the page, styled to match. Swap the resume by replacing `site/resume.pdf`, and put screenshots in `site/img/`.

## Run locally
```
python -m http.server 5178 --directory site
```
