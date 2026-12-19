// Seasonal looks. The designs live in the app; the owner switches them on in the website Admin → Settings → Season,
// and the server says whether the season is live today. Admins can also preview it before it starts.
export const SEASONS = ['christmas'];
export function activeSeason(settings, isAdmin) {
  const sn = settings && settings.season;
  if (!sn || !SEASONS.includes(sn.theme)) return null;
  if (settings.seasonLive) return sn;
  return isAdmin && sn.preview ? sn : null;
}
export const fmtSeasonEnd = (d) => {
  try { return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }); } catch { return d; }
};
