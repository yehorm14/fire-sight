/** The 30 largest cities of the UK and four more, with a shortcut or data of their own, each with its box [west, south, east, north] and its centre. */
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
  ['bradford', 'Bradford', [-2.07, 53.72, -1.64, 53.97], [-1.7520, 53.7938]],
  ['leicester', 'Leicester', [-1.22, 52.58, -1.04, 52.7], [-1.1332, 52.6362]],
  ['wakefield', 'Wakefield', [-1.63, 53.57, -1.19, 53.75], [-1.4977, 53.6830]],
  ['coventry', 'Coventry', [-1.62, 52.36, -1.42, 52.47], [-1.5106, 52.4081]],
  ['doncaster', 'Doncaster', [-1.35, 53.4, -0.86, 53.67], [-1.1331, 53.5228]],
  ['miltonkeynes', 'Milton Keynes', [-0.89, 51.96, -0.59, 52.2], [-0.7558, 52.0429]],
  ['salford', 'Salford', [-2.5, 53.41, -2.24, 53.55], [-2.2901, 53.4875]],
  ['sunderland', 'Sunderland', [-1.57, 54.8, -1.34, 54.95], [-1.3822, 54.9058]],
  ['brighton', 'Brighton', [-0.25, 50.79, -0.01, 50.9], [-0.1406, 50.8245]],
  ['wolverhampton', 'Wolverhampton', [-2.21, 52.54, -2.04, 52.64], [-2.1276, 52.5862]],
  ['derby', 'Derby', [-1.56, 52.86, -1.38, 52.97], [-1.4757, 52.9225]],
  ['hull', 'Hull', [-0.43, 53.72, -0.24, 53.82], [-0.3367, 53.7446]],
  ['stoke', 'Stoke-on-Trent', [-2.24, 52.94, -2.07, 53.1], [-2.1753, 53.0258]],
  ['plymouth', 'Plymouth', [-4.21, 50.34, -4.01, 50.45], [-4.1427, 50.3715]],
  ['southampton', 'Southampton', [-1.48, 50.88, -1.32, 50.96], [-1.4043, 50.9048]],
  ['swansea', 'Swansea', [-4.31, 51.53, -3.84, 51.78], [-3.9436, 51.6208]],
  ['peterborough', 'Peterborough', [-0.5, 52.5, -0.01, 52.68], [-0.2427, 52.5725]],
  ['portsmouth', 'Portsmouth', [-1.14, 50.77, -1.02, 50.86], [-1.0911, 50.7980]],
  ['york', 'York', [-1.23, 53.87, -0.92, 54.06], [-1.0815, 53.9590]],
].map(([id, name, box, centre]) => ({ id, name, box, centre }));

/** Where to look for a region of the engine simulation: at the city itself where the region is a whole county. */
export function outlineOf({ id, area, outline }) {
  const box = area && CITIES.find((city) => city.id === id)?.box;
  if (!box) return outline;
  const [west, south, east, north] = box;
  return [[[west, south], [east, south], [east, north], [west, north], [west, south]]];
}
