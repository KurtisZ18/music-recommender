import { useMemo, useState } from "react";
import Preview from "./Preview";
import { pairId, rank } from "../recommender";

function TrackDetails({ track }) {
  const summary = track.genres || [];
  return (
    <details className="track-details">
      <summary>Details</summary>
      {summary.length > 0 && (
        <p>
          {summary.join(" · ")}
          {track.genre_source === "artist"
            ? " (artist genres)"
            : track.genre_source === "release_group"
              ? " (album genres)"
              : ""}
        </p>
      )}
      {track.musicbrainz_url && (
        <p>
          <a href={track.musicbrainz_url} target="_blank" rel="noreferrer">
            MusicBrainz credits ↗
          </a>
        </p>
      )}
      {track.url && (
        <a href={track.url} target="_blank" rel="noreferrer">
          Find on Spotify ↗
        </a>
      )}
      {!summary.length && !track.url && <p>No extra details available.</p>}
    </details>
  );
}

export default function Recommendations({
  seed,
  tracks,
  feedback,
  model,
  discoveryMode,
  onModeChange,
  onRate,
  onPlay,
}) {
  const [genreFilter, setGenreFilter] = useState("");
  const ordered = useMemo(
    () =>
      rank(
        seed,
        genreFilter
          ? tracks.filter((track) => (track.genres || []).includes(genreFilter))
          : tracks,
        model,
      ),
    [seed, tracks, model, genreFilter],
  );
  const ratings = new Map(feedback.map((row) => [row.id, row.rating]));
  return (
    <>
      <section
        className="seed"

        aria-label="Selected song"
      >
        <div className="track-info">
          <p className="eyebrow">SIMILAR TO</p>
          <h2>{seed.name}</h2>
          <p>{seed.artist}</p>
          <TrackDetails track={seed} />
        </div>
        <Preview track={seed} onPlay={onPlay} />
      </section>
      <section aria-label="Recommendations">
        <div className="discovery-controls">
          <div
            className="search-modes"
            role="group"
            aria-label="Discovery mode"
          >
            <button
              type="button"
              aria-pressed={discoveryMode === "familiar"}

              onClick={() => onModeChange("familiar")}
            >
              Familiar
            </button>
            <button
              type="button"
              aria-pressed={discoveryMode === "explore"}

              onClick={() => onModeChange("explore")}
            >
              Explore
            </button>
          </div>
          <span className="mode-hint">
            {discoveryMode === "familiar"
              ? "More familiar artists and songs"
              : "Wider artist discovery and less-played songs"}
          </span>
        </div>
        {(seed.genres || []).length > 0 && (
          <div
            className="genre-filters"
            role="group"
            aria-label="Filter recommendations by genre"
          >
            {["", ...seed.genres].map((genre) => (
              <button
                key={genre}
                className="quiet"
                aria-pressed={genreFilter === genre}
                onClick={() => setGenreFilter(genre)}
              >
                {genre || "All genres"}
              </button>
            ))}
          </div>
        )}
        <div className="section-title">
          <h2>Recommendations</h2>
          <span>{model ? "Personalized order" : "Starting order"}</span>
        </div>
        <p className="rating-help">
          How similar does it feel?{" "}
          <span>1 · not similar &nbsp; 5 · very similar</span>
        </p>
        {!ordered.length && (
          <p className="empty">
            {genreFilter
              ? "No recommendations match this genre. Try All genres or another discovery mode."
              : "No recommendations for this recording yet. Try another song."}
          </p>
        )}
        <div className="song-list">
          {ordered.map((track, index) => {
            const rating = ratings.get(pairId(seed, track));
            return (
              <article className="song-row" key={pairId(seed, track)}>
                <span className="row-number" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="track-info">
                  <h3>{track.name}</h3>
                  <p>{track.artist}</p>
                  {track.reason && (
                    <p className="match-reason">{track.reason}</p>
                  )}
                  <TrackDetails track={track} />
                </div>
                <Preview track={track} onPlay={onPlay} />
                <fieldset>
                  <legend className="sr-only">
                    Similarity of {track.name}
                  </legend>
                  <div className="rating">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        aria-pressed={rating === value}
                        aria-label={`Rate ${track.name} ${value} out of 5 for similarity`}
                        onClick={() => onRate(track, value)}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
