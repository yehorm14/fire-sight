/** The larger cities with a shortcut or data of their own, each with its box [west, south, east, north] and its centre. */
export const CITIES = [
  ['glasgow', 'Glasgow', [-4.4, 55.78, -4.07, 55.93], [-4.2518, 55.8609]],
  ['edinburgh', 'Edinburgh', [-3.45, 55.82, -3.05, 56], [-3.1905, 55.9505]],
  ['london', 'London', [-0.52, 51.28, 0.34, 51.7], [-0.1276, 51.5074]],
  ['birmingham', 'Birmingham', [-2.21, 52.38, -1.7, 52.66], [-1.9003, 52.4797]],
  ['manchester', 'Manchester', [-2.5, 53.33, -1.99, 53.63], [-2.2446, 53.4794]],
  ['leeds', 'Leeds', [-1.89, 53.7, -1.29, 53.95], [-1.5479, 53.7974]],
  ['liverpool', 'Liverpool', [-3.12, 53.31, -2.75, 53.54], [-2.9855, 53.4072]],
  ['sheffield', 'Sheffield', [-1.66, 53.3, -1.25, 53.5], [-1.4701, 53.3811]],
  ['newcastle', 'Newcastle', [-1.8, 54.88, -1.35, 55.08], [-1.6131, 54.9738]],
  ['bristol', 'Bristol', [-2.73, 51.39, -2.45, 51.55], [-2.5951, 51.4538]],
  ['nottingham', 'Nottingham', [-1.31, 52.86, -1.02, 53.04], [-1.1496, 52.9533]],
  ['cardiff', 'Cardiff', [-3.35, 51.43, -3.06, 51.56], [-3.1791, 51.4811]],
  ['belfast', 'Belfast', [-6.06, 54.52, -5.79, 54.68], [-5.9301, 54.5968]],
  ['aberdeen', 'Aberdeen', [-2.21, 57.09, -2.04, 57.21], [-2.0943, 57.1497]],
  ['dundee', 'Dundee', [-3.1, 56.44, -2.83, 56.51], [-2.9707, 56.462]],
].map(([id, name, box, centre]) => ({ id, name, box, centre }));

/** Where to look for a region of the engine simulation: at the city itself where the region is a whole county. */
export function outlineOf({ id, area, outline }) {
  const box = area && CITIES.find((city) => city.id === id)?.box;
  if (!box) return outline;
  const [west, south, east, north] = box;
  return [[[west, south], [east, south], [east, north], [west, north], [west, south]]];
}
