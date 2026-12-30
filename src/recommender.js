// Learn only from MusicBrainz metadata, discovery provenance and local ratings.
export const STORAGE_KEY = "music-recommender.feedback.v3";
export const trackId = (track) =>
  track.id ||
  JSON.stringify([track.artist.toLowerCase(), track.name.toLowerCase()]);
export const pairId = (seed, track) =>
  JSON.stringify([trackId(seed), trackId(track)]);
const broad = new Set([
  "rock",
  "pop",
  "electronic",
  "jazz",
  "classical",
  "folk",
  "metal",
  "hip hop",
  "r&b",
]);
const genreWeight = (genre) => (broad.has(genre) ? 0.25 : 1);
const required = [
  "bias",
  "relatedArtist",
  "sameArtist",
  "genreOverlap",
  "genreDiscovery",
];
const validKey = (key) =>
  required.includes(key) || /^(artist|genre):[^\n]{1,180}$/.test(key);

export function features(seed, track) {
  const seedGenres = new Set(seed.genres || []);
  const genres = new Set(track.genres || []);
  const shared = [...seedGenres].filter((g) => genres.has(g));
  const union = new Set([...seedGenres, ...genres]);
  const total = [...union].reduce((sum, g) => sum + genreWeight(g), 0);
  const sameArtist = (seed.artist_ids || []).some((id) =>
    (track.artist_ids || []).includes(id),
  );
  const values = {
    bias: 1,
    relatedArtist: track.related_artist && !sameArtist ? 1 : 0,
    sameArtist: sameArtist ? 1 : 0,
    genreOverlap: total
      ? shared.reduce((sum, g) => sum + genreWeight(g), 0) / total
      : 0,
    genreDiscovery: track.genre_discovery ? 1 : 0,
  };
  for (const id of (track.artist_ids || []).slice(0, 3))
    values[`artist:${id}`] = 1;
  for (const genre of shared.slice(0, 8)) values[`genre:${genre}`] = 1;
  return values;
}

export function readFeedback() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (row) =>
          row &&
          typeof row.id === "string" &&
          Number.isInteger(row.rating) &&
          row.rating >= 1 &&
          row.rating <= 5 &&
          row.features &&
          typeof row.features === "object" &&
          Object.keys(row.features).length <= 20 &&
          required.every((key) => Number.isFinite(row.features[key])) &&
          Object.entries(row.features).every(
            ([key, value]) =>
              validKey(key) &&
              Number.isFinite(value) &&
              value >= 0 &&
              value <= 1,
          ),
      )
      .slice(-500);
  } catch {
    return [];
  }
}

export function hasLegacyRatings() {
  try {
    return (
      JSON.parse(localStorage.getItem("music-recommender.feedback.v2") || "[]")
        .length > 0
    );
  } catch {
    return false;
  }
}

export function saveRating(rows, seed, track, rating) {
  const id = pairId(seed, track);
  return [
    ...rows.filter((row) => row.id !== id),
    { id, rating, features: features(seed, track) },
  ].slice(-500);
}

// Heuristic starting weights; provenance is membership, never a probability.
const base = (x) =>
  0.55 * x.relatedArtist +
  0.25 * x.genreOverlap +
  0.15 * x.genreDiscovery +
  0.2 * x.sameArtist;
const dot = (weights, x) =>
  Object.entries(x).reduce(
    (sum, [key, value]) => sum + (weights[key] || 0) * value,
    0,
  );
export function train(rows) {
  if (!rows.length) return null;
  const weights = Object.create(null);
  for (let epoch = 0; epoch < 250; epoch++) {
    const gradient = Object.create(null);
    rows.forEach((row) => {
      const error =
        base(row.features) + dot(weights, row.features) - (row.rating - 1) / 4;
      Object.entries(row.features).forEach(([key, value]) => {
        gradient[key] = (gradient[key] || 0) + (error * value) / rows.length;
      });
    });
    Object.entries(gradient).forEach(([key, value]) => {
      weights[key] =
        (weights[key] || 0) - 0.12 * (value + 0.08 * (weights[key] || 0));
    });
  }
  return weights;
}

export function rank(seed, tracks, model) {
  const sorted = tracks
    .map((track) => {
      const x = features(seed, track);
      return { ...track, score: base(x) + (model ? dot(model, x) : 0) };
    })
    .sort((a, b) => b.score - a.score);
  // Limit each artist to two songs, including after personalization.
  const counts = new Map();
  return sorted
    .filter((track) => {
      const artists = track.artist_ids?.length
        ? track.artist_ids
        : [track.artist.toLowerCase()];
      if (artists.some((id) => (counts.get(id) || 0) >= 2)) return false;
      artists.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1));
      return true;
    })
    .slice(0, 24);
}
