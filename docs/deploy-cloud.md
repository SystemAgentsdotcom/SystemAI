# Running the website in the cloud (your own server, free)

This guide runs **the whole system on one cloud server** with Docker:
website, API, Whisper, Remotion, FFmpeg **and the local AI (Ollama)**. The app uses no paid services:
all AI keeps running on your own server.

```
Internet ──► Caddy (free HTTPS, optional) ──► app (website + API + render) ──► ollama (local AI)
                                                   │
                                                   └── "storage" volume (uploads & videos, permanent)
```

## Server requirements

| | Minimum | Recommended |
|---|---|---|
| CPU | 2 cores | 4 cores or more |
| Memory | 8 GB (with swap) | 16–24 GB |
| Disk | 40 GB | 100 GB+ |
| System | Ubuntu 22.04/24.04 or Debian 12, x86-64 or ARM64 | |

Without a GPU the local AI (`qwen3:4b`) still works, just slower: planning the scenes can take
a few minutes per video. Rendering a 1-minute video takes about 5–15 minutes, depending on the number of cores.

### Server options

- **Oracle Cloud "Always Free"** (free): an ARM Ampere A1 machine with up to 4 cores, 24 GB memory and 200 GB disk.
  Enough to run everything. Sign-up asks for a credit card for verification, but you are not charged
  as long as you only use resources labelled *Always Free*. Sometimes it says "Out of capacity";
  try another region or try again later.
- **Your own computer + online link** (free): `Windows/Mac - 3 Start Website (online link)`. This is not the cloud;
  the website is only online while the computer is on.
- **GitHub Codespaces** (free monthly quota): see [codespaces.md](codespaces.md).
- **A paid VPS** (Hetzner, DigitalOcean, etc.) works with exactly the same steps, with a monthly cost.
- **Hugging Face Spaces** Docker is now paid (see [deploy-huggingface.md](deploy-huggingface.md)).

## 1. Prepare the server

Example for Oracle Cloud:
1. Create an instance: **Compute → Instances → Create instance**.
   - Image: **Ubuntu 24.04** (Canonical). Shape: **Ampere → VM.Standard.A1.Flex**, 4 OCPU, 24 GB.
   - Boot volume: raise it to 100–200 GB (still free up to 200 GB in total).
   - Save the SSH key you are given.
2. Open the ports in Oracle's firewall: **Networking → Virtual Cloud Networks → (VCN) → Security Lists →
   Default → Add Ingress Rules**, source `0.0.0.0/0`, TCP, ports **80, 443** (HTTPS) or **8000** (without HTTPS).
3. Log in to the server: `ssh ubuntu@SERVER-IP`.

## 2. Get the code

Public repository:
```bash
git clone https://github.com/relzvan/ai-video-generator.git
```
If the repository is private, create a GitHub token (Settings → Developer settings → Fine-grained tokens,
*Contents: Read* access for this repository) and use it as the password when `git clone` asks you to sign in.
Or upload the project folder with `scp`.

```bash
cd ai-video-generator
```

## 3. Install and run (one command)

With free HTTPS, without buying a domain (uses the name `IP.sslip.io`):
```bash
sudo bash deploy/install-server.sh --https
```
With your own domain (first point the domain's DNS A record to the server IP):
```bash
sudo bash deploy/install-server.sh --domain video.example.com
```
Without HTTPS (http://SERVER-IP:8000):
```bash
sudo bash deploy/install-server.sh
```

The script installs Docker, adds swap when memory is small, creates the `.env` file with a
**random password**, opens the server's firewall, builds the image, and starts everything.
At the end it shows the website address and password. The first build takes 10–20 minutes.

The AI model (about 6 GB) downloads in the background. Follow it with:
```bash
docker compose logs -f ollama-pull
```
Until the model is ready, scenes are planned with simple rules. Videos can still be made.

## Settings

Everything is in the `.env` file in the project folder (full example: `deploy/.env.example`). After changing it:
```bash
sudo docker compose up -d
```
(add `--profile https` when you use HTTPS).

| Variable | Default | Meaning |
|---|---|---|
| `APP_PASSWORD` | (required) | Website password |
| `DOMAIN` | | Domain for HTTPS |
| `WHISPER_LANGUAGE` | `en` | Default spoken language (`id`, `es`, …, or `auto` to detect). Each video can pick its own |
| `JOB_RETENTION_DAYS` | `30` | Finished videos are deleted automatically after this many days (`0` = never) |
| `REMOTION_CONCURRENCY` | cores − 1 | Frames rendered at the same time (never more than the cores) |
| `RENDER_TIMEOUT_MINUTES` | `90` | Renders that take longer are stopped |
| `MIN_FREE_DISK_MB` | `2048` | Uploads are refused when free disk space is below this |
| `OLLAMA_PULL` | `qwen3:4b` | AI models to download |

## Maintenance

Update to the latest code (videos, settings and AI models stay safe):
```bash
git pull
```
```bash
sudo bash deploy/install-server.sh --https
```

View the logs:
```bash
sudo docker compose logs -f app
```

Back up all videos to the file `storage-backup.tar.gz`:
```bash
sudo docker run --rm -v ai-video-generator_storage:/data -v "$PWD":/backup alpine tar czf /backup/storage-backup.tar.gz -C /data .
```

Stop everything:
```bash
sudo docker compose --profile https down
```

## Security

- The website, the API **and all video/thumbnail files** can only be opened after signing in with the password.
  The browser keeps the login as a cookie for 30 days (`SESSION_DAYS`).
- After 10 wrong passwords from one IP address, logins from that IP are refused for 15 minutes.
- Changing `APP_PASSWORD` signs out every browser that was signed in.
- With HTTPS, port 8000 is only open inside the server (`APP_BIND=127.0.0.1`).
