import React, { useEffect, useRef, useState } from "react";
import { get, errorMessage } from "./api";
import SearchResults from "./components/SearchResults";
import Recommendations from "./components/Recommendations";
import {
  hasLegacyRatings,
  readFeedback,
  saveRating,
  STORAGE_KEY,
  train,
} from "./recommender";

export default function App() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("tracks");
  const [results, setResults] = useState(null);
  const [seed, setSeed] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [discoveryMode, setDiscoveryMode] = useState("familiar");
  const [legacyRatings] = useState(hasLegacyRatings);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [feedback, setFeedback] = useState(readFeedback);
  const [model, setModel] = useState(() => train(feedback));
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [storageError, setStorageError] = useState("");
  const controller = useRef(null);
  const audio = useRef(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      audio.current?.pause();
    },
    [],
  );

  function start(message) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    audio.current?.pause();
    setLoading(message);
    setError("");
    setWarning("");
    setNotice("");
    return request;
  }
  function changeMode(next) {
    start("");
    setMode(next);
    setSeed(null);
    setTracks([]);
    setResults(null);
  }
  async function search(event) {
    event.preventDefault();
    if (query.trim().length < 3) return;
    const request = start("Searching…");
    setSeed(null);
    setTracks([]);
    setResults(null);
    try {
      const data = await get(
        "search",
        { q: query.trim(), type: mode },
        request.signal,
      );
      if (!request.signal.aborted)
        setResults({
          kind: mode,
          items: mode === "artists" ? data.artists : data.tracks,
        });
    } catch (err) {
      if (!request.signal.aborted) setError(errorMessage(err));
    } finally {
      if (!request.signal.aborted) setLoading("");
    }
  }
  async function browseArtist(artist, page = 0) {
    const request = start(`Loading songs by ${artist.name}…`);
    setSeed(null);
    setTracks([]);
    try {
      const data = await get(
        "artist-tracks",
        { artist_id: artist.id, page },
        request.signal,
      );
      if (!request.signal.aborted)
        setResults({
          kind: "tracks",
          items: data.tracks,
          artist,
          page: data.page,
          hasMore: data.has_more,
        });
    } catch (err) {
      if (!request.signal.aborted) setError(errorMessage(err));
    } finally {
      if (!request.signal.aborted) setLoading("");
    }
  }
  async function choose(track, nextMode = discoveryMode) {
    const request = start("Finding similar songs…");
    setSeed(null);
    setTracks([]);
    try {
      const data = await get(
        "recommendations",
        { track_id: track.id, mode: nextMode },
        request.signal,
      );
      if (request.signal.aborted) return;
      setDiscoveryMode(nextMode);
      setSeed(data.seed);
      setTracks(data.tracks);
      setWarning(data.warning);
    } catch (err) {
      if (!request.signal.aborted) setError(errorMessage(err));
    } finally {
      if (!request.signal.aborted) setLoading("");
    }
  }
  function back() {
    start("");
    setSeed(null);
    setTracks([]);
  }
  function play(element) {
    if (audio.current && audio.current !== element) audio.current.pause();
    audio.current = element;
  }
  function persist(next) {
    setFeedback(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setStorageError("");
    } catch {
      setStorageError(
        "Browser storage is unavailable. Ratings will last only for this visit.",
      );
    }
  }
  function rate(track, rating) {
    persist(saveRating(feedback, seed, track, rating));
    setDirty(true);
    setNotice("Rating saved. Update the order when you’re ready.");
  }
  function retrain() {
    setModel(train(feedback));
    setDirty(false);
    setNotice(`Order updated using ${feedback.length} song-pair ratings.`);
  }
  function reset() {
    if (
      !window.confirm(
        "Delete all saved ratings and reset your model in this browser?",
      )
    )
      return;
    persist([]);
    setModel(null);
    setDirty(false);
    setNotice("Ratings cleared. Using the starting order.");
  }

  return (
    <div className="app">
      <header className="header">
        <a href={import.meta.env.BASE_URL} className="brand">
          kin<span aria-hidden="true">.</span>
        </a>
      </header>
      <main>
        <section className="search-section">
          <h1 className="sr-only">Music search</h1>
          <form onSubmit={search} className="search-form">
            <div className="search-modes" role="group" aria-label="Search for">
              <button
                type="button"
                aria-pressed={mode === "tracks"}
                onClick={() => changeMode("tracks")}
              >
                Songs
              </button>
              <button
                type="button"
                aria-pressed={mode === "artists"}
                onClick={() => changeMode("artists")}
              >
                Artists
              </button>
            </div>
            <label className="sr-only" htmlFor="query">
              {mode === "artists"
                ? "Artist name"
                : "Song title and optional artist"}
            </label>
            <div className="search-row">
              <input
                id="query"
                value={query}
                minLength={3}
                maxLength={250}
                required
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                placeholder={
                  mode === "artists"
                    ? "Search an artist"
                    : "Search songs and artists"
                }
              />
              <button type="submit" disabled={query.trim().length < 3}>
                Search
              </button>
            </div>
          </form>
          <div className="model-bar">
            <details className="taste-settings">
              <summary>
                Your taste <span>· {feedback.length} ratings</span>
              </summary>
              <p>
                Ratings stay in this browser and personalize your
                recommendations. Your model is rebuilt from them when you
                return. Nothing is shared with other listeners.
              </p>
              <p>
                Clearing site data removes your ratings. Different browsers and
                site addresses have separate profiles.
              </p>
              {legacyRatings && (
                <p>
                  Your previous audio-based ratings are kept separately. This
                  artist-and-genre model starts with new ratings.
                </p>
              )}
              <button
                className="text-button"
                disabled={!feedback.length}
                onClick={reset}
              >
                Reset ratings
              </button>
            </details>
            {dirty && (
              <button className="quiet" onClick={retrain}>
                Update order
              </button>
            )}
          </div>
        </section>
        <div className="messages">
          <p className="status" role="status">
            {loading || notice}
          </p>
          {error && (
            <p className="error banner" role="alert">
              {error}
            </p>
          )}
          {warning && <p className="banner">{warning}</p>}
          {storageError && (
            <p className="error banner" role="alert">
              {storageError}
            </p>
          )}
        </div>
        {results && !seed && (
          <SearchResults
            results={results}
            loading={loading}
            onBrowse={browseArtist}
            onChoose={choose}
          />
        )}
        {seed && (
          <>
            <button className="text-button back" onClick={back}>
              ← Back to results
            </button>
            <Recommendations
              key={`${seed.id}-${discoveryMode}`}
              seed={seed}
              tracks={tracks}
              feedback={feedback}
              model={model}
              discoveryMode={discoveryMode}
              onModeChange={(next) => choose(seed, next)}
              onRate={rate}
              onPlay={play}
            />
          </>
        )}
        <footer>
          <span>Discovery by ListenBrainz · Metadata by MusicBrainz.</span>
          <span>Previews courtesy of iTunes, where available.</span>
        </footer>
      </main>
    </div>
  );
}
