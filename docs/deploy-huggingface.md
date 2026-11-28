# Putting the website online with Hugging Face Spaces

> **Note (27 Nov 2026):** Docker Spaces on Hugging Face now **require a paid (PRO) plan**.
> Only Static Spaces are still free. For a free option, use `Windows/Mac - 3 Start Website (online link)`
> (the website goes online from your own computer), or GitHub Codespaces ([codespaces.md](codespaces.md)).
> The guide below only applies if you subscribe to PRO.
> A free cloud alternative: your own server with Docker, see [deploy-cloud.md](deploy-cloud.md).

The website, server, Whisper and Remotion all run in **one Space**.
The local AI (Ollama) is not included in the Space, so scenes are planned with simple rules.

## 1. Create a Hugging Face account
1. Open https://huggingface.co/join and sign up (free).
2. Confirm your email.

## 2. Create a new Space
1. Open https://huggingface.co/new-space
2. Fill in:
   - **Space name:** for example `ai-video-generator`
   - **License:** any (for example `other`)
   - **Select the Space SDK:** choose **Docker** → **Blank** template
   - **Space hardware:** **CPU basic · FREE**
   - **Visibility:** **Public**. (A private Space cannot be opened without a Hugging Face login. The app's own password protects it.)
3. Click **Create Space**.

## 3. Set the website password
On the Space page → **Settings** → **Variables and secrets** → **New secret**:
- **Name:** `APP_PASSWORD`
- **Value:** a password of your choice (you type this on the website)

Optional, as a normal **Variable**:
- `WHISPER_LANGUAGE`: `en` (English) by default. Set `id`, `es`, … if your narration is almost always in
  another language; each video can still pick its own language.

## 4. Create a token for uploading the code
1. Open https://huggingface.co/settings/tokens → **Create new token**
2. Choose the **Write** type, name it for example `upload-space`, then click **Create**.
3. Copy the token. **Never share this token with anyone, including in a chat.**

## 5. Send the code to the Space
Run this in a terminal, from the `ai-video-generator` folder. Replace `USERNAME` with your Hugging Face account name:

```bash
git remote add space https://huggingface.co/spaces/USERNAME/ai-video-generator
```
```bash
git push space main
```

When asked to sign in:
- **Username:** your Hugging Face account name
- **Password:** the **token** from step 4 (not your account password)

If the push is rejected because the Space already has a starter file (README), run once:
```bash
git push space main --force
```

## 6. Wait for the build
Open the **Logs** tab on the Space page. The first build takes about **10–20 minutes**, because it installs
FFmpeg, Chrome and Remotion and downloads the Whisper model. Once the status is **Running**, your website is online at:

```
https://USERNAME-ai-video-generator.hf.space
```

## Updating after changes
After every code change, just run:
```bash
git push space main
```
The Space rebuilds automatically.

## Limits
- **Rendering is slower** than on your own computer. A 1-minute video takes about 5–10 minutes.
- **The server sleeps** when it is not used for about 2 days. When you open it again, wait about 1 minute for it to wake up.
- **Files are not permanent.** Videos can disappear when the Space restarts or rebuilds, so **download** them right after they finish.
- **One video is processed at a time.** Others wait in the queue.
