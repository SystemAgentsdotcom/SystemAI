"""The AI behind scene planning and revisions.

Free cloud models are used when an API key is set (no payment needed for any of these):
  - Google Gemini   GEMINI_API_KEY      free tier, key from https://aistudio.google.com/apikey
  - Groq            GROQ_API_KEY        free tier, key from https://console.groq.com/keys
  - OpenRouter      OPENROUTER_API_KEY  free models, key from https://openrouter.ai/keys
Any other OpenAI-compatible service (paid OpenAI, a self-hosted server…) works with AI_BASE_URL + AI_API_KEY.

Without a key, or when the cloud call fails (rate limit, outage), the local Ollama model is used, and
without Ollama the callers fall back to their rule-based planners. A video is always made.
"""
from __future__ import annotations

import json
import logging
import re
import time
import urllib.error
import urllib.request

from app.config import AI_API_KEY, AI_BASE_URL, AI_MODEL, AI_PROVIDER, OLLAMA_MODEL, OLLAMA_URL

log = logging.getLogger("llm")

PROVIDERS = {
    "gemini": {"base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "model": "gemini-flash-latest", "name": "Google Gemini"},
    "groq": {"base_url": "https://api.groq.com/openai/v1", "model": "openai/gpt-oss-120b", "name": "Groq"},
    "openrouter": {"base_url": "https://openrouter.ai/api/v1", "model": "openrouter/free", "name": "OpenRouter"},
    "openai": {"base_url": "https://api.openai.com/v1", "model": "gpt-4.1-mini", "name": "OpenAI"},
    "custom": {"base_url": "", "model": "", "name": "Custom"},
}


def _cloud() -> dict | None:
    """The configured cloud provider: {base_url, model, key, label}, or None."""
    if AI_PROVIDER == "ollama" or not AI_API_KEY:
        return None
    p = PROVIDERS.get(AI_PROVIDER, PROVIDERS["custom"])
    base = (AI_BASE_URL or p["base_url"]).rstrip("/")
    model = AI_MODEL or p["model"]
    if not base or not model:
        return None
    return {"base_url": base, "model": model, "key": AI_API_KEY, "label": f"{AI_PROVIDER}:{model}"}


# ---------- Ollama (local)

def ollama_models() -> list[str]:
    try:
        with urllib.request.urlopen(f"{OLLAMA_URL}/api/tags", timeout=3) as resp:
            return [m["name"] for m in json.loads(resp.read()).get("models", [])]
    except Exception:  # noqa: BLE001
        return []


def ollama_available(model: str = OLLAMA_MODEL) -> bool:
    return any(n == model or n.startswith(model + ":") for n in ollama_models())


def call_ollama(prompt: str, schema: dict, model: str = OLLAMA_MODEL, images: list[str] | None = None,
                temperature: float = 0.5, timeout: int = 900) -> dict:
    """Chat call with a JSON-schema constrained answer. images: base64 strings (vision models)."""
    message: dict = {"role": "user", "content": prompt}
    if images:
        message["images"] = images
    body = json.dumps({
        "model": model, "stream": False, "think": False, "format": schema, "messages": [message],
        "options": {"temperature": temperature, "num_ctx": 8192},
    }).encode()
    req = urllib.request.Request(f"{OLLAMA_URL}/api/chat", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(json.loads(resp.read())["message"]["content"])


# ---------- cloud (OpenAI-compatible chat completions)

def parse_json(text: str) -> dict:
    """The JSON object in a model answer (tolerates ```json fences and text around it)."""
    text = (text or "").strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        out = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            raise
        out = json.loads(text[start:end + 1])
    if not isinstance(out, dict):
        raise ValueError("The AI answer is not a JSON object")
    return out


def _post(url: str, key: str, payload: dict, timeout: int) -> dict:
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {key}",
        # OpenRouter shows these on its dashboard; other providers ignore them.
        "HTTP-Referer": "https://github.com/SystemAgentsdotcom/SystemAI", "X-Title": "AI Video Generator",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def call_cloud(prompt: str, schema: dict, temperature: float = 0.5, images: list[str] | None = None,
               timeout: int = 300, retries: int = 4) -> dict:
    c = _cloud()
    if c is None:
        raise RuntimeError("No cloud AI configured")
    content: list | str = prompt
    if images:
        content = [{"type": "text", "text": prompt}] + [
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b}"}} for b in images]
    system = ("You answer with one JSON object only, no other text. It must follow this JSON schema:\n"
              + json.dumps(schema, separators=(",", ":")))
    payload = {"model": c["model"], "temperature": temperature,
               "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
               "response_format": {"type": "json_object"}}
    if AI_PROVIDER == "gemini":
        payload["reasoning_effort"] = "low"  # scene planning needs little "thinking"; keeps it fast
    url = c["base_url"] + "/chat/completions"
    last: Exception | None = None
    for attempt in range(retries):
        try:
            data = _post(url, c["key"], payload, timeout)
            return parse_json(data["choices"][0]["message"]["content"])
        except urllib.error.HTTPError as e:
            last = e
            detail = e.read()[:300].decode(errors="replace")
            if e.code == 400 and ("reasoning_effort" in payload or "response_format" in payload):
                # Some models reject these options; the schema in the prompt is enough.
                payload.pop("reasoning_effort" if "reasoning_effort" in payload else "response_format")
                continue
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(min(30, 4 * 2 ** attempt))
                continue
            raise RuntimeError(f"{c['label']} returned HTTP {e.code}: {detail}") from e
        except (json.JSONDecodeError, ValueError, KeyError) as e:
            last = e  # malformed answer: ask again
            continue
    raise RuntimeError(f"{c['label']} failed: {last}")


# ---------- public API

def available() -> bool:
    """True when some AI (cloud or local) can answer."""
    return _cloud() is not None or ollama_available()


def label() -> str:
    c = _cloud()
    if c:
        return c["label"]
    return f"ollama:{OLLAMA_MODEL}" if ollama_available() else "rules"


def call_json(prompt: str, schema: dict, temperature: float = 0.5, images: list[str] | None = None) -> tuple[dict, str]:
    """Asks the best available AI for a JSON answer. Returns (answer, name of the model that answered).
    Cloud first, then local Ollama. Raises when neither works."""
    errors = []
    if _cloud() is not None:
        try:
            return call_cloud(prompt, schema, temperature, images), label()
        except Exception as e:  # noqa: BLE001
            log.warning("Cloud AI failed, trying local AI: %s", e)
            errors.append(str(e))
    if ollama_available():
        return call_ollama(prompt, schema, images=images, temperature=temperature), f"ollama:{OLLAMA_MODEL}"
    raise RuntimeError("No AI available. " + " ".join(errors))
