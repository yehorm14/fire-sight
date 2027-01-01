import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LIVE_SOURCES } from './liveSources';
import SourceCredits from './SourceCredits';
import { LONDON_SOURCE, UK_SOURCE } from './ukSource';
import { SourcesContext } from './useSources';

const record = (id) => JSON.parse(readFileSync(`public/data/city3d/sources/${id}.json`, 'utf8'));
const committed = Object.fromEntries(['buildings', 'terrain', 'contours', 'fires', 'floods', 'wards_text'].map((id) => [id, record(id)]));
// The flood sources the build drew, from the scenarios in floods.json, so a build without coastal still passes.
const index = JSON.parse(readFileSync('public/data/city3d/floods.json', 'utf8'));
const drawn = [...new Set(index.scenarios.map(({ source }) => source))];
const STATEMENT_TITLES = { river: 'River Flood Maps', 'surface-water': 'Surface Water & Small Watercourses Flood Maps', coastal: 'Coastal Flood Maps' };
const show = (sources) => render(<SourcesContext.Provider value={sources}><SourceCredits /></SourcesContext.Provider>);
const entry = (name) => screen.getByText(name, { selector: 'strong' }).closest('li');

it('gives source, licence, date and limits for every layer with a record', () => {
  show({ ...committed, ...LIVE_SOURCES });
  for (const name of ['Buildings', 'Terrain', 'Height lines', 'Flood extents', 'Streets, river and names', 'Street tile service']) {
    expect(entry(name)).toHaveTextContent(/Licence: .+\. Date: /);
  }
  expect(entry('Fires and ward shapes')).toHaveTextContent(/Licence: .+\. SFRS counts published: 2026-10-30\./);
  for (const [id, name] of [['buildings', 'Buildings'], ['terrain', 'Terrain'], ['contours', 'Height lines'], ['fires', 'Fires and ward shapes']]) {
    expect(within(entry(name)).getByText(committed[id].limits[0])).toBeInTheDocument();
  }
});

it("carries SEPA's attribution statements for every flood source that was drawn, and for no other", () => {
  show({ ...committed, ...LIVE_SOURCES });
  const flood = entry('Flood extents');
  expect(drawn.length).toBeGreaterThan(0);
  for (const source of Object.keys(STATEMENT_TITLES)) {
    const info = index.attribution_statements[source];
    if (drawn.includes(source)) {
      expect(flood).toHaveTextContent(`${STATEMENT_TITLES[source]} (SEPA's ${info.document.replace(/\.pdf$/, '')}, ${info.document_date}):`);
      for (const { holder, text } of info.entries) expect(flood).toHaveTextContent(`${holder}: ${text.join(' ')}`);
    } else {
      expect(info).toBeUndefined();
      expect(flood).not.toHaveTextContent(`${STATEMENT_TITLES[source]} (SEPA's`);
    }
  }
  expect(flood).toHaveTextContent(index.attribution_statements[drawn[0]].required);
  expect(flood).not.toHaveTextContent('not yet carried');
  expect(flood).not.toHaveTextContent('incomplete');
  expect(index.scenarios.every((scenario) => scenario.dataset_statements_carried)).toBe(true);
});

it("keeps SEPA's words apart from Fire Sight's notes", () => {
  show(committed);
  const flood = entry('Flood extents');
  expect(flood).toHaveTextContent(/SEPA's words:.*indicative.*Notes by Fire Sight, not by SEPA:.*carried word for word/);
  expect(flood).not.toHaveTextContent("SEPA's wording ends here");
  expect(flood).not.toHaveTextContent('are and are not for follows');
  const [sepaList] = within(flood).getAllByRole('list', { hidden: true });
  expect(within(sepaList).getAllByRole('listitem', { hidden: true })[0]).toHaveTextContent(committed.floods.limits[1]);
});

it('writes a credit that several layers ask for only once', () => {
  const licences = [{ for: 'Maps', name: 'OGL', url: 'https://example.org', credit: 'Contains one shared credit' }];
  show({ ...committed, floods: { ...committed.floods, licences }, terrain: { ...committed.terrain, licences } });
  expect(document.querySelector('.city-credits > p').textContent.match(/Contains one shared credit/g)).toHaveLength(1);
});

it('never repeats the name of an entry as the name of its source', () => {
  show({ ...committed, ...LIVE_SOURCES });
  for (const name of screen.getAllByRole('listitem', { hidden: true }).map((item) => item.querySelector(':scope > strong')).filter(Boolean)) {
    const link = name.parentElement.querySelector(':scope > a');
    if (link) expect(link.textContent).not.toBe(name.textContent);
  }
});

it('says what the streets may be missing and that their age is not known', () => {
  show(LIVE_SOURCES);
  for (const name of ['Streets, river and names', 'Street tile schema', 'Street tile service']) {
    expect(entry(name)).toHaveTextContent(`Limits of ${name.toLowerCase()}`);
    expect(entry(name)).toHaveTextContent('does not know how old the map data is');
  }
  expect(entry('Streets, river and names')).toHaveTextContent('may be incomplete, wrong or out of date');
});

it('names a layer with no source record instead of leaving it out', () => {
  show(LIVE_SOURCES);
  expect(entry('Ward text (block lists and street names)')).toHaveTextContent('no source record is available');
  expect(entry('Ward text (block lists and street names)')).not.toHaveTextContent('There are no street names');
  expect(entry('Flood extents')).toHaveTextContent('no source record is available');
});

it('adds the ward text credit as soon as its record exists', () => {
  show({ wards_text: { ...committed.fires, title: 'Ward text fixture' } });
  expect(entry('Ward text (block lists and street names)')).toHaveTextContent('Ward text fixture');
  expect(entry('Ward text (block lists and street names)')).not.toHaveTextContent('no source record');
});

it("credits OS's street names as the OS licence file states them, and says what they are not", () => {
  show(committed);
  const ward = entry('Ward text (block lists and street names)');
  const streets = Boolean(committed.wards_text.counts.roads);
  expect(streets).toBe(true);
  expect(ward).toHaveTextContent('Contains Ordnance Survey data © Crown copyright and database right 2026. Licence terms: http://os.uk/opendata/licence.');
  expect(ward).toHaveTextContent('nearest named street');
  expect(ward).toHaveTextContent("It is not the block's address");
  expect(ward).not.toHaveTextContent(/Street names are not included/);
});

it("links every source's licence, not only the one the ward text record has room for", () => {
  show(committed);
  const links = within(entry('Ward text (block lists and street names)')).getAllByRole('link', { hidden: true })
    .map((link) => link.getAttribute('href'));
  for (const url of [committed.buildings.licence_url, committed.floods.licence_url, 'http://os.uk/opendata/licence']) {
    expect(links).toContain(url);
  }
});

it("shows OS's credit line without opening anything", () => {
  const { container } = show(committed);
  const line = container.querySelector('.city-credits > p');
  expect(line).toHaveTextContent('Contains Ordnance Survey data © Crown copyright and database right 2026.');
});

it("links SEPA's hosted attribution documents, and each file is there", () => {
  show(committed);
  expect(committed.floods.documents.length).toBeGreaterThan(0);
  for (const { name, url } of committed.floods.documents) {
    expect(within(entry('Flood extents')).getByRole('link', { name, hidden: true })).toHaveAttribute('href', url);
    expect(readFileSync(`public${url}`).subarray(0, 5).toString()).toBe('%PDF-');
  }
});

it.each([['uk-risk', UK_SOURCE], ['uk-risk-buildings', LONDON_SOURCE]])('dates the scores of %s by the release that the page loads', (folder, { source_date: shown }) => {
  const read = (file) => JSON.parse(readFileSync(`public/data/${folder}/${file}`, 'utf8'));
  const { release } = read('current.json');
  expect(shown).toBe(`release ${release}, made on ${read(`${release}/manifest.json`).made}`);
});
