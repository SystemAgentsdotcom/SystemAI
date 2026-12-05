# Run the website online without your own computer (GitHub Codespaces, free)

The website runs on **a cloud computer provided by GitHub**. You only need a browser, on a laptop
or a phone. Nothing to install, and no credit or debit card needed.

**Limits of the free plan (important):**
- Free quota per month: **120 core-hours**. This website uses a 4-core machine, so about **30 hours per month**.
  The quota only counts while the codespace is running.
- A codespace **stops by itself** when it is not used (30 minutes by default). Starting it again is one click.
- Free storage is 15 GB. The website uses about 10 GB, so **download finished videos**
  and then delete them from the website.
- When the quota runs out, the codespace stops until next month. **You are never billed** as long as there
  is no payment method on your GitHub account.

## First time (once, 15–25 minutes)

1. Open https://github.com/SystemAgentsdotcom/SystemAI (sign in to GitHub).
2. Click the green **Code** button → **Codespaces** tab → **…** button → **New with options**.
3. Fill in:
   - **Branch:** `main`
   - **Machine type:** **4-core**
4. Click **Create codespace**.
5. Wait. The terminal at the bottom shows the installation. When it finishes you see:
   ```
   WEBSITE:  https://xxxx-8000.app.github.dev
   ```
   The address is also saved in the file **`LINK-WEBSITE.txt`** (see the file list on the left).
6. Open that address in a new tab. The website is ready (no password by default).

The website can be opened from any device while the codespace is running.
Keep the address; it **stays the same** every time you start the codespace again.

## Next times

1. Open https://github.com/codespaces
2. Click your existing **SystemAI** codespace. Wait 1–2 minutes until it opens.
3. A terminal named **Start website + keep awake** opens by itself and goes through three steps:
   1. **Checking for a new version**: downloads the newest code from GitHub and installs it (1–3 minutes
      extra only when there is new code).
   2. **Starting the website**: shows the address when the website is ready. If the website was already
      running the newest version, it is left running, so nobody using it is interrupted.
   3. **Keeping the codespace awake** (see *Recommended settings*).

   Open the address from `LINK-WEBSITE.txt`.

If the website does not open, type this in the codespace terminal and press Enter:
```bash
bash scripts/codespace-start.sh
```

## Updating to the latest version

Automatic: every time the codespace starts, it downloads the newest code from GitHub, installs new
packages and rebuilds the website when needed (1–3 minutes extra), then starts the website.

While the codespace is running, it also checks GitHub every 2 minutes. When there is new code and no
video is being made, it updates and restarts the website by itself (about 1–3 minutes; a video that is
being made is finished first). Log: `storage/logs/autoupdate.log`. To turn this off, add a Codespaces
variable `AUTOUPDATE` with value `0`.

To update by hand right away, type this in the terminal (it restarts the website,
so do it when no video is being made):
```bash
bash scripts/codespace-start.sh
```
If it says it could not update (because files were changed inside the codespace), this takes the
GitHub version and discards those local changes:
```bash
git fetch && git reset --hard @{u} && bash scripts/codespace-start.sh
```

## Recommended settings

Open https://github.com/settings/codespaces:
- **Default idle timeout:** `240` minutes, so the codespace does not stop in the middle of a long render.

**Staying on while others use the website:** people visiting the website do not count as activity for
GitHub, so on its own the codespace would stop after its idle timeout. When the codespace opens in the
browser, the terminal **Start website + keep awake** (`scripts/codespace-login.sh`), after updating and
starting the website, keeps it on for **4 hours** (longer while a video is still being made). Leave the codespace tab open and the
computer awake. Stop it early with **Ctrl+C** in that terminal. Codespaces variables: `KEEP_AWAKE=0` turns it
off, `KEEP_AWAKE_HOURS=8` changes the limit (`0` = no limit). Every hour it runs uses the free quota.
If VS Code asks whether to allow automatic tasks, choose **Allow**.
- **Default retention period:** a codespace that is not opened during this period is **deleted together with
  its videos** (30 days by default). Open the codespace at least once before that period ends.

**Password (off by default):** anyone with the website address can use it. To require a password, on the same
page add **Secrets → New secret**, name `APP_PASSWORD`, select the `SystemAI` repository. It applies to
codespaces created after that. In an existing codespace, set `APP_PASSWORD=...` in `backend/.env` and run
`bash scripts/codespace-start.sh`.

## Saving quota

- When you are done, stop it: https://github.com/codespaces → **…** on the codespace → **Stop codespace**.
- Check the remaining quota: https://github.com/settings/billing (Codespaces section).
- Short videos (30–60 seconds) render much faster.

## Notes

- Large uploads are sent in 5 MB pieces, so big talking-head videos (up to 2 GB) work through Codespaces;
  they just take a while to upload.
- Finished videos are deleted automatically 14 days after their last change (`JOB_RETENTION_DAYS` in
  `backend/.env`). The website shows this above the video list.
- If the codespace is deleted, all videos in it are deleted too.
