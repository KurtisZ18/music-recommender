"""Provider adapters. Cache metadata only; never download preview audio."""

import re
import unicodedata
from urllib.parse import urlencode, urlparse

import requests
from django.conf import settings
from django.core.cache import cache


class ProviderError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def fetch_json(url, params):
    try:
        response = requests.get(url, params=params, timeout=(3, 8))
        if response.status_code == 429:
            raise ProviderError(
                "The music provider is rate limiting requests. Please wait and try again.",
                429,
            )
        if response.status_code == 404:
            raise ProviderError(
                "This recording was not found by the music provider.", 404
            )
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Expected an object")
        return data
    except (requests.RequestException, ValueError):
        # Requests exceptions can contain URLs with API keys. Never expose them.
        raise ProviderError(
            "The music provider is unavailable. Please try again shortly."
        ) from None


def safe_url(value, domain):
    if not isinstance(value, str):
        return ""
    parsed = urlparse(value)
    host = parsed.hostname or ""
    return (
        value
        if parsed.scheme == "https" and (host == domain or host.endswith("." + domain))
        else ""
    )


def normalize(value):
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFKC", value).casefold()))


class PreviewClient:
    def find(self, artist, track):
        country = settings.ITUNES_COUNTRY
        key = "itunes:" + urlencode(
            {"artist": artist, "track": track, "country": country}
        )
        cached = cache.get(key)
        if cached is not None:
            return cached
        # Shared per-process quota; use a shared cache before scaling to multiple workers.
        cache.add("itunes:budget", 0, 60)
        if cache.incr("itunes:budget") > 18:
            raise ProviderError(
                "Preview lookup limit reached. Please wait a minute and try again.", 429
            )
        data = fetch_json(
            "https://itunes.apple.com/search",
            {
                "term": f"{artist} {track}",
                "entity": "song",
                "media": "music",
                "country": country,
                "limit": 15,
            },
        )
        result = {"preview": None}
        for item in data.get("results", []):
            # Conservative identity match: do not substitute covers or different versions.
            if normalize(item.get("artistName", "")) != normalize(artist):
                continue
            if normalize(item.get("trackName", "")) != normalize(track):
                continue
            audio = safe_url(item.get("previewUrl", ""), "mzstatic.com") or safe_url(
                item.get("previewUrl", ""), "itunes.apple.com"
            )
            store = safe_url(item.get("trackViewUrl", ""), "apple.com")
            if audio and store:
                store += ("&" if "?" in store else "?") + "app=itunes"
                result = {"preview": {"url": audio, "store_url": store}}
                break
        cache.set(key, result, 3600)
        return result
