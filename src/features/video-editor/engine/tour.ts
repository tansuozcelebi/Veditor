// Whether this browser has already been through (or skipped) the introduction.
const SEEN = 'veditor.tour.seen';
export const tourSeen = () => { try { return localStorage.getItem(SEEN) !== null; } catch { return true; } };
export const markSeen = () => { try { localStorage.setItem(SEEN, new Date().toISOString()); } catch { /* private mode: it will be offered again */ } };
