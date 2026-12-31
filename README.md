# Krocco Pinball by Ogbe

## Weekly Collection Drops (`weekly-art.json`)

The table automatically switches its backglass art, primary bumper cap, and daily-challenge theme each week (Puerto Rico time, UTC-4) using `weekly-art.json`.

To add a new weekly drop from a `@keepitkrocco` post on X, run:

```bash
python3 /workspace/krocco-pinball/tools/add_weekly_drop.py <post_id> [week_start_YYYY-MM-DD] [theme_name] [flavor_line] [image_url]
```

Example:
```bash
python3 /workspace/krocco-pinball/tools/add_weekly_drop.py 2137867095581028472 2027-01-25 "SWAMP DROP" "FRESH FROM @KEEPITKROCCO"
```

The script downloads the post image, cuts out the character for the bumper cap using `/workspace/rembg-venv`, saves optimized WebP assets into `src/assets/weekly/`, and appends the new entry to `src/weekly-art.json`.

## Updates Panel (`updates.json`)

The main menu has an **UPDATES** button that opens a scrollable list of every update, newest first. The list comes from `src/updates.json` (copied to `publish/updates.json` when publishing).

**Every future update must add an entry** at the top of `updates.json`:

```json
{ "id": "unique-id", "date": "YYYY-MM-DD", "title": "Short title", "bullets": ["Plain-language change", "..."] }
```

Use a new `id` each time; players see a small "NEW" dot until they open the panel for the latest `id`.

`tools/add_weekly_drop.py` adds a "New weekly art drop" entry to `src/updates.json` automatically.
