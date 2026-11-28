# Post-patch checklist

Goal: stay **ahead of ranked copy-paste**. Day 0 is shop truth + patch notes + kit identity. Ladder confirms later.

## Day 0 — patch drops

- [ ] Read official notes: new gods, new aspects, buffs, nerfs, item changes, shop removals
- [ ] Ingest + rebuild with gates:

```text
cd "C:\Projects\Smite 2 Data Base"
python -m smite2db.ship --scrape
```

  Fast path if scrape already done: `python -m smite2db.refresh --scrape`

- [ ] Ban anything missing from the live shop (`REMOVED_OR_UNAVAILABLE_ITEM_KEYS` in `smite2db/conquest_builds.py` + mirror in `docs/app.js`)
- [ ] Seed new god / new aspect kit text if the wiki lags (`kit_overrides.json`, aspect description seeds)
- [ ] Update the ahead-of-meta layer in `data/featured_builds.json`:
  - [ ] `overview` chips (gods up/down + items worth a look)
  - [ ] Featured tours for the real patch stories (plain English)
- [ ] Re-export after editorial edits: `python -m smite2db.refresh`
- [ ] Smoke Builds (search-only home still works):
  - [ ] New gods (every native role)
  - [ ] New aspects (vs base — paths must differ)
  - [ ] Buffed gods still load sane paths
  - [ ] Nerfed gods still load (missing = fail; softer = ok)
  - [ ] Touched starters / items appear where expected
- [ ] Commit + push → githack is live
- [ ] Netlify when credits allow: `python -m smite2db.ship --deploy-netlify` or `netlify deploy --prod --dir=docs`

Live mirrors while Netlify is blocked:

- https://raw.githack.com/KR8ZYSHO3/Smite-Database-and-Build-Analysis-Tool/main/docs/index.html
- https://raw.githack.com/KR8ZYSHO3/Smite-Database-and-Build-Analysis-Tool/main/docs/standalone.html

Local: `cd docs; python -m http.server 8765` → http://127.0.0.1:8765/

## Days 1–3 — stay ahead

- [ ] Trust notes + kit identity + live shop over early Masters item rates
- [ ] Fix broken paths from smoke / playtest only
- [ ] Do **not** rewrite the whole roster because one streamer ran something
- [ ] Keep Featured spicy / aspect-first; leave thin-ladder noise alone

## ~Day 5–14 — meta forms

- [ ] Refresh high-SR inspiration when samples aren’t garbage:

```text
python -m smite2db.ship --refresh-inspire
```

- [ ] Tier delta vs pre-patch: `python -m smite2db.ship_report --vs <pre-patch-commit>`
- [ ] Soft-update overview chips if something clearly over/underperformed
- [ ] Leave Featured as guided ideas unless a path is actually wrong

## Recurring one-liner

Scrape → ship (gates pass) → Featured/overview → smoke new/buffed/nerfed → push → later refresh inspire.

## Pass / fail rules

| Pass | Fail |
|------|------|
| Card opens; role shell matches the job | God/aspect missing or empty |
| New aspect ≠ base path | Aspect overwrote base (or vice versa) |
| Removed shop items gone from paths | Banned item still recommended |
| Conf low + small n on brand-new picks is fine | Fixture / pen / role-job gate red on ship |

## Preferred commands

```text
python -m smite2db.ship                  # analyze + fixtures + export + report
python -m smite2db.ship --scrape         # wiki first, then ship
python -m smite2db.ship --refresh-inspire
python -m smite2db.ship --deploy-netlify # soft-fail on credits
python -m smite2db.refresh               # fast analyze + export, no full gates
python -m smite2db.ship_report --vs <commit>
```
