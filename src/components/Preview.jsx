import React, { useEffect, useRef, useState } from "react";
import { get, errorMessage } from "../api";

export default function Preview({ track, onPlay }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function load() {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    setError("");
    try {
      const data = await get(
        "preview",
        { artist: track.artist, track: track.name },
        request.signal,
      );
      if (!request.signal.aborted) setResult(data);
    } catch (err) {
      if (!request.signal.aborted) setError(errorMessage(err));
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }
  return (
    <div className="preview">
      {!result && (
        <button className="quiet" disabled={loading} onClick={load}>
          {loading ? "Finding preview…" : "Listen to a preview"}
        </button>
      )}
      {result?.preview && (
        <>
          <audio
            aria-label={`Preview of ${track.name} by ${track.artist}`}
            controls
            preload="none"
            src={result.preview.url}
            onPlay={(event) => onPlay(event.currentTarget)}
            onError={() =>
              setError(
                "This preview is unavailable. You can open the song in iTunes below.",
              )
            }
          />
          <a
            href={result.preview.store_url}
            target="_blank"
            rel="noreferrer"
            className="store-link"
          >
            Open in iTunes ↗
          </a>
          <small>Preview provided courtesy of iTunes.</small>
        </>
      )}
      {result && !result.preview && (
        <small>No matching preview in this storefront.</small>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
