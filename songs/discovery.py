"""MusicBrainz catalog and ListenBrainz discovery. Metadata only, no audio."""

from hashlib import sha256
from threading import Lock
from time import monotonic, sleep
from urllib.parse import urlencode, quote
from uuid import UUID
import re
import requests
from django.core.cache import cache
from .utils import ProviderError, normalize

USER_AGENT = "Kin/0.3 (https://github.com/KurtisZ18/music-recommender)"
_mb_lock = Lock()
_mb_last = 0
BROAD_GENRES = {
    "rock",
    "pop",
    "electronic",
    "jazz",
    "classical",
    "folk",
    "metal",
    "hip hop",
    "r&b",
}


def valid_id(value):
    try:
        return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError):
        return ""


def quoted(value):
    # Only literal terms enter Lucene queries, never user-supplied operators.
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def request_json(base, path, params):
    global _mb_last
    key = (
        "discovery:v1:"
        + sha256((base + path + urlencode(params, doseq=True)).encode()).hexdigest()
    )
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:

        def send():
            return requests.get(
                base + path,
                params=params,
                headers={"User-Agent": USER_AGENT},
                timeout=(3, 12),
            )

        if "musicbrainz.org" in base:
            # One worker with multiple threads shares this gate. See deployment notes.
            with _mb_lock:
                sleep(max(0, 1.1 - (monotonic() - _mb_last)))
                _mb_last = monotonic()
                response = send()
                if response.status_code == 503:
                    sleep(max(0, 1.1 - (monotonic() - _mb_last)))
                    _mb_last = monotonic()
                    response = send()
        else:
            response = send()
            if response.status_code in (502, 503):
                sleep(1.1)
                response = send()
        if response.status_code in (429, 503):
            raise ProviderError(
                "The discovery service is busy. Please wait a moment and try again.",
                429,
            )
        if response.status_code == 404:
            raise ProviderError(
                "No discovery data is available for this recording yet.", 404
            )
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, (dict, list)):
            raise ValueError()
    except (requests.RequestException, ValueError):
        raise ProviderError(
            "The discovery service is unavailable. Please try again shortly."
        ) from None
    cache.set(key, data, 86400)
    return data


def genre_names(rows):
    # Keep recognized, positively voted genres, ordered by community votes.
    names = []
    rows = [row for row in rows if isinstance(row, dict)]
    for row in sorted(rows, key=lambda row: row.get("count", 0), reverse=True):
        name = row.get("name", row.get("tag"))
        if not isinstance(name, str) or row.get("count", 1) <= 0:
            continue
        if not (row.get("id") or row.get("genre_mbid")):
            continue
        name = " ".join(name.casefold().split())
        if name and name not in names:
            names.append(name)
    return names[:8]


def mb_track(raw):
    credit = [c for c in raw.get("artist-credit", []) if isinstance(c, dict)]
    artist = "".join(
        c.get("name", c.get("artist", {}).get("name", "")) + c.get("joinphrase", "")
        for c in credit
    )
    ident = valid_id(raw.get("id"))
    artist_ids = [valid_id(c.get("artist", {}).get("id")) for c in credit]
    return {
        "id": ident,
        "name": raw.get("title", ""),
        "artist": artist,
        "artist_ids": [artist_id for artist_id in artist_ids if artist_id],
        "genres": genre_names(raw.get("genres", [])),
        "genre_source": "recording",
        "version": raw.get("disambiguation", ""),
        "url": "https://open.spotify.com/search/"
        + quote(raw.get("title", "") + " " + artist, safe=""),
        "musicbrainz_url": "https://musicbrainz.org/recording/" + ident,
    }


class DiscoveryClient:
    def mb(self, path, params=None):
        return request_json(
            "https://musicbrainz.org/ws/2/", path, {**(params or {}), "fmt": "json"}
        )

    def lb(self, path, params=None):
        return request_json("https://api.listenbrainz.org/1/", path, params or {})

    def search_tracks(self, query):
        words = re.findall(r"\w+", query, re.UNICODE)
        if len(query.strip()) < 3 or not words:
            raise ValueError("Enter at least three characters to search.")
        # Every word must match the title or credited artist, in any order.
        terms = " AND ".join(
            f"(recording:{quoted(w)} OR artist:{quoted(w)})" for w in words[:30]
        )
        data = self.mb(
            "recording", {"query": f"({terms}) AND status:official", "limit": 50}
        )
        if isinstance(data, dict) and data.get("recordings") == []:
            data = self.mb("recording", {"query": terms, "limit": 50})
        if not isinstance(data, dict) or not isinstance(data.get("recordings"), list):
            raise ProviderError("MusicBrainz returned an unexpected search response.")
        raw = data["recordings"]

        # Prefer official studio recordings over bootlegs without hiding versions.
        def order(r):
            live = (
                "live"
                in (r.get("disambiguation", "") + " " + r.get("title", "")).lower()
            )
            official = any(v.get("status") == "Official" for v in r.get("releases", []))
            return (
                live,
                not official,
                bool(r.get("disambiguation")),
                -int(r.get("score", 0)),
            )

        tracks, seen = [], set()
        for item in sorted(raw, key=order):
            track = mb_track(item)
            identity = (
                normalize(track["name"]),
                tuple(track["artist_ids"]),
                track["version"],
            )
            if track["id"] and track["artist"] and identity not in seen:
                tracks.append(track)
                seen.add(identity)
        return tracks[:15]

    def search_artists(self, query):
        if len(query.strip()) < 3:
            raise ValueError("Enter at least three characters to search.")
        data = self.mb("artist", {"query": "artist:" + quoted(query), "limit": 15})
        if not isinstance(data, dict) or not isinstance(data.get("artists"), list):
            raise ProviderError("MusicBrainz returned an unexpected artist response.")
        return [
            {
                "id": a["id"],
                "name": a["name"],
                "description": a.get("disambiguation", ""),
                "url": "https://musicbrainz.org/artist/" + a["id"],
            }
            for a in data["artists"]
            if valid_id(a.get("id")) and a.get("name")
        ]

    def artist_tracks(self, artist_id, page=0):
        data = self.mb(
            "recording",
            {
                "artist": artist_id,
                "inc": "artist-credits",
                "limit": 20,
                "offset": page * 20,
            },
        )
        if not isinstance(data, dict) or not isinstance(data.get("recordings"), list):
            raise ProviderError("MusicBrainz returned an unexpected catalog response.")
        return {
            "tracks": [mb_track(r) for r in data["recordings"]],
            "page": page,
            "has_more": (page + 1) * 20 < data.get("recording-count", 0)
            and page < 1000,
        }

    def metadata(self, ids):
        tracks = {ident: cache.get("mb-recording:v1:" + ident) for ident in ids}
        tracks = {ident: track for ident, track in tracks.items() if track is not None}
        missing = [ident for ident in ids if ident not in tracks]
        if not missing:
            return tracks
        try:
            data = self.lb(
                "metadata/recording/",
                {"recording_mbids": ",".join(missing), "inc": "artist tag"},
            )
        except ProviderError:
            if tracks:
                return tracks
            raise
        if not isinstance(data, dict):
            raise ProviderError("ListenBrainz returned unexpected recording metadata.")
        for ident in missing:
            raw = data.get(ident)
            if not isinstance(raw, dict):
                continue
            recording, artist, tags = (
                raw.get("recording", {}),
                raw.get("artist", {}),
                raw.get("tag", {}),
            )
            if not recording.get("name") or not artist.get("name"):
                continue
            source = next(
                (
                    s
                    for s in ("recording", "release_group", "artist")
                    if genre_names(tags.get(s, []))
                ),
                "artist",
            )
            tracks[ident] = {
                "id": ident,
                "name": recording["name"],
                "artist": artist["name"],
                "artist_ids": [
                    a["artist_mbid"]
                    for a in artist.get("artists", [])
                    if valid_id(a.get("artist_mbid"))
                ],
                "genres": genre_names(tags.get(source, [])),
                "genre_source": source,
                "url": "https://open.spotify.com/search/"
                + quote(recording["name"] + " " + artist["name"], safe=""),
                "musicbrainz_url": "https://musicbrainz.org/recording/" + ident,
            }
            cache.set("mb-recording:v1:" + ident, tracks[ident], 86400)
        return tracks

    def recommendations(self, track_id, mode="familiar"):
        raw = self.mb("recording/" + track_id, {"inc": "artists+genres"})
        if not isinstance(raw, dict) or not raw.get("title"):
            raise ProviderError(
                "MusicBrainz returned an unexpected recording response."
            )
        seed = mb_track(raw)
        warnings = []
        try:
            enriched = self.metadata([track_id]).get(track_id)
            if enriched:
                seed.update({k: enriched[k] for k in ("genres", "genre_source")})
        except ProviderError:
            warnings.append(
                "Genre metadata is unavailable; related-artist discovery is still used."
            )
        candidates = {}
        radio_mode, pop_begin, pop_end = (
            ("easy", 50, 100) if mode == "familiar" else ("hard", 0, 70)
        )
        popularity = {"pop_begin": pop_begin, "pop_end": pop_end}
        # Radio membership means a related artist, not a similarity percentage.
        for artist_id in seed["artist_ids"][:2]:
            try:
                groups = self.lb(
                    "lb-radio/artist/" + artist_id,
                    {
                        "mode": radio_mode,
                        "max_similar_artists": 8,
                        "max_recordings_per_artist": 3,
                        **popularity,
                    },
                )
                if not isinstance(groups, dict) or any(
                    not isinstance(rows, list) for rows in groups.values()
                ):
                    raise ProviderError("Unexpected artist discovery response.")
                for group, rows in list(groups.items())[:9]:
                    for row in rows[:3]:
                        ident = valid_id(row.get("recording_mbid"))
                        if ident and ident != track_id:
                            candidates[ident] = {
                                "related_artist": group not in seed["artist_ids"],
                                "genre_discovery": False,
                            }
            except ProviderError:
                warnings.append(
                    "Related-artist discovery is unavailable for this artist. Genre matches are used where available."
                )
        # Add a separate genre-based pool, favoring specific styles over broad labels.
        genres = sorted(seed["genres"], key=lambda g: g in BROAD_GENRES)[:2]
        if genres:
            try:
                rows = self.lb(
                    "lb-radio/tags",
                    {"tag": genres, "operator": "OR", "count": 16, **popularity},
                )
                if not isinstance(rows, list):
                    raise ProviderError("Unexpected genre discovery response.")
                for row in rows[:16]:
                    ident = valid_id(row.get("recording_mbid"))
                    if ident and ident != track_id:
                        candidates.setdefault(
                            ident, {"related_artist": False, "genre_discovery": False}
                        )["genre_discovery"] = True
            except ProviderError:
                warnings.append(
                    "Genre discovery is unavailable; showing related-artist results where available."
                )
        ids = list(candidates)[:60]
        metadata = {}
        for start in range(0, len(ids), 30):
            try:
                metadata.update(self.metadata(ids[start : start + 30]))
            except ProviderError:
                warnings.append("Some recommendation metadata could not be loaded.")
        tracks, seen = [], {
            (normalize(seed["name"]), tuple(sorted(seed["artist_ids"])))
        }
        for ident in ids:
            track = metadata.get(ident)
            if not track:
                continue
            identity = (normalize(track["name"]), tuple(sorted(track["artist_ids"])))
            if identity in seen:
                continue
            seen.add(identity)
            track.update(candidates[ident])
            track["shared_genres"] = [g for g in seed["genres"] if g in track["genres"]]
            same_artist = bool(set(track["artist_ids"]) & set(seed["artist_ids"]))
            track["related_artist"] = track["related_artist"] and not same_artist
            reasons = (
                ["Same artist" if same_artist else "Related artist"]
                if (same_artist or track["related_artist"])
                else []
            )
            if track["shared_genres"]:
                reasons.append("Shared " + ", ".join(track["shared_genres"][:2]))
            elif track["genre_discovery"]:
                reasons.append("Found through genre discovery")
            track["reason"] = " · ".join(reasons)
            tracks.append(track)
        if not seed["genres"]:
            warnings.append(
                "No genre tags were found for this song; results rely on related artists."
            )
        if ids and len(metadata) < len(ids):
            warnings.append("Some recordings have no usable metadata and were omitted.")
        if not tracks:
            warnings.append(
                "No usable artist or genre recommendations were found. Try another song or discovery mode."
            )
        return {
            "seed": seed,
            "tracks": tracks,
            "warning": " ".join(dict.fromkeys(warnings)),
            "mode": mode,
        }
