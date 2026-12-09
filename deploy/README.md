# Running the weekly capacity report on the node host

These steps set up the report run, once a week, on the host that runs the Lotus nodes, under
`/opt/dire-states`, next to sector-spiegel, message-mix and fil-release. Each run writes the week's
issue, in English and Chinese, into a clone of this repo, commits it and pushes to `main`; the push
starts the Pages workflow, which publishes the posts. Your admin login (e.g. `ptrk`) owns the files
there, and the service runs as root. Run the steps as that login; `sudo` marks what needs root.

Unlike the other projects, code, data and posts are one repo, and it is also pushed to from
elsewhere (hand-written posts, template changes). So the run pulls first and never force-pushes.

## 1. Prerequisites

`/opt/dire-states`, Node 26 at `/opt/dire-states/node` and `/opt/dire-states/.ssh/known_hosts` are
shared with sector-spiegel. If they are not there yet, set them up as in sector-spiegel's
`deploy/README.md`, steps 1–3 (prerequisites, directories, `ssh-keyscan`). The report needs no
`npm install`: it uses only Node itself.

On GitHub, `dire-states/blog` must exist with `main` pushed, and **Settings → Pages → Source** set
to "GitHub Actions".

```sh
node --version     # 26
mkdir -p /opt/dire-states/blog
```

## 2. Deploy key

```sh
cd /opt/dire-states
ssh-keygen -t ed25519 -N '' -C "blog@$(hostname)" -f .ssh/blog
cat .ssh/blog.pub
```

On GitHub, add the public key to `dire-states/blog` under **Settings → Deploy keys → Add deploy
key**, with **Allow write access** ticked. Delete any old key of a previous install there.

## 3. Clone

```sh
cd /opt/dire-states/blog
git clone \
  -c core.sshCommand="ssh -i /opt/dire-states/.ssh/blog -o IdentitiesOnly=yes -o UserKnownHostsFile=/opt/dire-states/.ssh/known_hosts" \
  -c user.name=dire-states -c user.email=339008527+dire-states@users.noreply.github.com \
  git@github.com:dire-states/blog.git
# Root's git refuses repos owned by another user unless they are marked safe.
sudo git config --system --add safe.directory /opt/dire-states/blog/blog
```

The clone must contain the previous issue's snapshot in `data/capacity/`: each issue is compared
with the one before it.

## 4. Test by hand

```sh
cd /opt/dire-states/blog/blog
sudo NO_PUSH=1 scripts/publish.sh   # ~8 min; writes and commits the issue, no push
git show --stat                     # one commit: a snapshot, and a post and charts per language
sudo scripts/publish.sh             # pushes the commit above; the post goes live
```

The run ends with `published <commit> Capacity report, week NN YYYY` and `done in <N>s`. The second
command finds that the week already has its issue, so it only pushes what the first left behind and
then stops with `week NN already has an issue`. The node defaults to `192.168.50.123:1234`; set
`LOTUS_API` if it lives elsewhere.

To look at an issue before it goes out, build it from the unpushed commit on any machine with the
repo's dependencies installed (`npm run dev`).

## 5. Schedule

The units are linked from this repo, not copied, so a pull plus `daemon-reload` applies changes.
`/opt` must be on the root filesystem for linked units to load at boot.

```sh
D=/opt/dire-states/blog/blog/deploy
sudo systemctl link $D/capacity-report.service
sudo systemctl enable --now $D/capacity-report.timer
systemctl list-timers 'capacity-report*'
```

The run is on Monday at midnight UTC, or at the next boot if the host was down then. It waits up to
3 hours for the node to sync, and starts after the daily mainnet runs of the other projects.

- Run now: `sudo systemctl start capacity-report`
- Logs: `sudo journalctl -u capacity-report -e`
- Failures: `systemctl --failed`. A run that fails while reading the node, for example a node out
  of sync or unreachable, writes and commits nothing; start it by hand once the node is back, or the
  week has no issue. A failed push leaves the commit local; the next run pushes it.
- A run also writes and commits nothing if the English and Chinese posts do not carry the same
  figures; the log lists the differences. That is a fault in a template in `reports/capacity/`: fix
  it, push, and start the run again.
- A week gets one issue. A second run in the same week stops with `week NN already has an issue`.
  To redo the week's issue with fresh figures: `sudo node reports/capacity.mjs --publish --force`,
  then commit `data/capacity` and `posts` and push.
- A clone with uncommitted changes stops the runs (`publish.sh` refuses). Look at `git status` and
  fix it by hand.
- If the host was down on Monday, the issue is dated the day it ran, and its "Leaving this week"
  section covers only the rest of the week.

## Correcting a published issue

Wording lives in the templates in `reports/capacity/` (`en.mjs`, `zh.mjs`); a generated post is
overwritten the next time it is rendered, so do not edit it by hand. From any clone:

```sh
node reports/capacity.mjs --publish --date 2026-12-14   # re-render from the stored snapshot
git add posts && git commit -m "Re-render week 51" && git push
```

## Updating the scripts

The run pulls the repo itself, so a pushed change to the report is used by the next run.

```sh
sudo systemctl daemon-reload    # if a unit file changed
```
