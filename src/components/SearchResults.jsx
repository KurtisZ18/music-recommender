export default function SearchResults({
  results,
  loading,
  onBrowse,
  onChoose,
}) {
  return (
    <section aria-label="Search results" aria-busy={!!loading}>
      <div className="section-title">
        <h2>
          {results.artist
            ? results.artist.name
            : results.kind === "artists"
              ? "Artists"
              : "Choose a song"}
        </h2>
        <span>
          {results.artist
            ? `Page ${results.page + 1}`
            : `${results.items.length} results`}
        </span>
      </div>
      {!results.items.length && (
        <p className="empty">
          {results.kind === "artists"
            ? "No artists found. Try a different name."
            : results.artist
              ? "No songs available for this artist profile. Try another result."
              : "No songs found. Try a different song or artist name."}
        </p>
      )}
      <div className="search-results">
        {results.items.map((item, index) => (
          <article key={`${item.id}-${index}`} className="result">
            <div className="track-info">
              <h3>{item.name}</h3>
              {results.kind === "tracks" ? (
                <>
                  <p>{item.artist}</p>
                  {item.version && (
                    <p className="match-reason">{item.version}</p>
                  )}
                </>
              ) : (
                <>
                  {item.description && <p>{item.description}</p>}
                  {item.url && (
                    <a
                      className="subtle-link"
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Artist profile ↗
                    </a>
                  )}
                </>
              )}
            </div>
            <button
              className="quiet"
              disabled={!!loading}
              onClick={() =>
                results.kind === "artists" ? onBrowse(item) : onChoose(item)
              }
            >
              {results.kind === "artists" ? "Browse songs" : "Find similar"}{" "}
              <span aria-hidden="true">→</span>
            </button>
          </article>
        ))}
      </div>
      {results.artist && (
        <nav className="pagination" aria-label="Artist songs pages">
          <button
            className="quiet"
            disabled={!!loading || results.page === 0}
            onClick={() => onBrowse(results.artist, results.page - 1)}
          >
            Previous
          </button>
          <button
            className="quiet"
            disabled={!!loading || !results.hasMore}
            onClick={() => onBrowse(results.artist, results.page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
