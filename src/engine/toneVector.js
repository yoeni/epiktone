// The numbers a reference and a factory sound are compared by: 1/3-octave
// levels 79 Hz - 8 kHz without their mean, then four distortion cues.
const FROM = 1;
export const BANDS = 21;
export const BAND_HZ = Array.from({ length: BANDS }, (_, i) => 1000 * 2 ** ((i + FROM - 12) / 3));

export function centre(values) {
  const known = values.filter(Number.isFinite);
  const mean = known.reduce((sum, v) => sum + v, 0) / Math.max(1, known.length);
  return values.map(v => Number.isFinite(v) ? v - mean : null);
}

// Entries are null where the recording has no information (low sample rate).
// Returns null for stored profiles, which lack the spectrum.
export function toneVector(features) {
  const db = features.spectrum?.db;
  if (!Array.isArray(db) || !Number.isFinite(features.flatnessDb)) return null;
  const bands = centre(db.slice(FROM, FROM + BANDS));
  return [...bands, features.crestDb, features.waveCrestDb, features.flatnessDb, features.hfRatioDb]
    .map(v => Number.isFinite(v) ? v : null);
}
