import { useEffect, useState } from 'react';
import '../../App.css';
import './record.css';
import { storedNightMode } from '../../storedNightMode';
import { useApiResource } from '../../useApiResource';
import FireSightMark from '../FireSightMark';
import CouncilRecord from './CouncilRecord';
import HundredFires from './HundredFires';
import { NATIONS, firesIn, formatLink, inHundred, kindsOf, missOf, number, parseLink, verdict } from './record';

const DOCS = 'https://github.com/yehorm14/fire-sight/blob/main/docs/UK_RISK.md';
const FAILED = 'The predictions could not load.';
const OPENING_COUNCIL = { england: 'Birmingham', scotland: 'Glasgow City' };

function Choice({ label, options, value, onChoose }) {
  return (
    <div className="record-choice" role="group" aria-label={label}>
      {options.map(({ id, label: name }) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChoose(id)}>{name}</button>
      ))}
    </div>
  );
}

function Ranking({ data, kind, at }) {
  const { years } = data.kinds[kind];
  const what = firesIn(data.nation, kind);
  return (
    <section aria-labelledby="record-ranking">
      <h2 id="record-ranking">Every year, against a simpler way</h2>
      <p>
        The simplest forecast is a list of areas by the fires they had before. A model is only worth having if it beats that list.
        This is how many of every 100 {what} fell in the tenth of areas each of them put on top. A tenth picked at random would have about 10.
      </p>
      <table className="record-years">
        <thead><tr><th scope="col">Year</th><th scope="col">Fire Sight</th><th scope="col">Past fires alone</th></tr></thead>
        <tbody>
          {years.map((line, index) => (
            <tr key={data.years[index]} className={index === at ? 'record-chosen' : undefined}>
              <th scope="row">{data.years[index]}</th><td>{(line.top_tenth * 100).toFixed(1)}</td><td>{(line.past_fires_alone * 100).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {kind === 'homes' && data.nation === 'england' && (
        <p>
          No forecast could come near 100. In made-up fires, where the true risk of every area was known, knowing it caught 30 of every 100
          home fires. The rest is chance.
        </p>
      )}
    </section>
  );
}

function Totals({ data, kind, at }) {
  const { years } = data.kinds[kind];
  const nation = NATIONS.find(({ id }) => id === data.nation).name;
  const councils = data.councils.length;
  return (
    <section aria-labelledby="record-totals">
      <h2 id="record-totals">How many fires</h2>
      <p>
        The model is made to say where, not how many: it takes the total of the newest year it knows, so it misses every rise and fall
        of the whole nation. Each council also gets a likely range that should hold nine times in ten, which would be{' '}
        {Math.round(councils * 0.9)} of {nation}’s {councils} councils.
      </p>
      <table className="record-years">
        <thead><tr><th scope="col">Year</th><th scope="col">Forecast</th><th scope="col">Happened</th><th scope="col">Councils in range</th></tr></thead>
        <tbody>
          {years.map((line, index) => (
            <tr key={data.years[index]} className={index === at ? 'record-chosen' : undefined}>
              <th scope="row">{data.years[index]}</th>
              <td>{number(line.forecast)}<small>{missOf(line.forecast, line.fires)}</small></td>
              <td>{number(line.fires)}</td><td>{line.councils_in_range}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Locked({ data }) {
  const { locked, nation } = data;
  const england = nation === 'england';
  return (
    <section aria-labelledby="record-locked">
      <h2 id="record-locked">The real test: {locked.forecast_year}</h2>
      <p>
        The forecast for April 2026 to March 2027 was written down on 28 December 2026 and is not changed. For {england ? 'England' : 'Scotland'} it
        expects {number(locked.expected.homes)} home fires and {number(locked.expected.buildings)} {firesIn(nation, 'buildings')}. It will be marked here
        when the fires are published:
      </p>
      {england ? (
        <ol className="record-dates">
          <li><b>End of January 2027</b> Fires of each fire service up to September 2026. That is half of the year and no small areas, so it can only check totals.</li>
          <li><b>Summer 2027</b> Fires of every small area for the whole year. Only then can the ranking be marked.</li>
        </ol>
      ) : (
        <p>Scotland’s newest fires by small area are for {data.years.at(-1)}, so this forecast has longer to wait than England’s.</p>
      )}
      {data.london && (
        <p>
          <b>An early sign from London.</b> London publishes its fires every month and to the metre, so single buildings can be looked at already. Of
          {' '}{number(data.london.fires)} fires in buildings other than homes from April to October 2026, {inHundred(data.london.in_top_hundredth)} in
          every 100 were in the 1% of buildings ranked highest. The model had not learned from these fires, but they were public before the forecast was
          written down, so this is a sign and not the test.
        </p>
      )}
      <p>
        Anyone can check that it was not edited: <a href={`/data/uk-risk/${locked.release}/${nation}/areas.csv`} download>download the locked forecast</a> and
        compare its SHA-256 fingerprint.
      </p>
      <p className="record-print"><code>{locked.sha256}</code></p>
    </section>
  );
}

function Method({ data }) {
  const england = data.nation === 'england';
  return (
    <section aria-labelledby="record-method">
      <h2 id="record-method">How the past was tested</h2>
      <ul className="record-notes">
        <li><b>These are replays.</b> The model was made in December 2026. Nobody saw these forecasts at the time, and its design was chosen with these years in view.</li>
        {england
          ? <li><b>It was kept from peeking.</b> For each year it learned only from fires of earlier years, and from facts about places that were published before the year began.</li>
          : (
            <li>
              <b>It was kept from seeing later fires.</b> Each year is forecast two years ahead, because Scotland’s figures come out late. What it knows
              about places is from the 2020 deprivation index and the 2022 census, so for the first years it knew a little more than it could have.
            </li>
          )}
        <li>
          <b>Wales and Northern Ireland are missing.</b> They publish no fires by small area, so their forecasts cannot be marked this way.
        </li>
        <li><b>It ranks areas.</b> It never says that a building will burn, and says nothing about a household.</li>
      </ul>
      <p className="record-alone"><a href={DOCS}>Method, limits and sources on GitHub</a></p>
      <p className="record-small">
        Fires: {england ? 'Ministry of Housing, Communities and Local Government, incident level datasets' : 'Scottish Fire and Rescue Service, statistics.gov.scot'}.
        Contains public sector information licensed under the Open Government Licence v3.0. A year runs from April to March. {england
          ? 'Commercial building fires leave out sheds, farms, prisons, hospitals and places where people live.'
          : 'Fires in other buildings include sheds, garages, prisons and hospitals, because Scotland does not separate them.'}
      </p>
    </section>
  );
}

function Results({ data, kind, year, councilCode, onYear, onCouncil }) {
  const at = data.years.includes(year) ? data.years.indexOf(year) : data.years.length - 1;
  const line = data.kinds[kind].years[at];
  const what = firesIn(data.nation, kind);
  const nation = NATIONS.find(({ id }) => id === data.nation).name;
  const council = data.councils.find(({ code }) => code === councilCode)
    ?? data.councils.find(({ name }) => name === OPENING_COUNCIL[data.nation]) ?? data.councils[0];
  return (
    <>
      <Choice label="Year" options={data.years.map((id) => ({ id, label: id }))} value={data.years[at]} onChoose={onYear} />
      <section className="record-first" aria-label={`The result for ${data.years[at]}`}>
        <div role="status">
          <p className="record-answer">
            {inHundred(line.top_tenth)} of every 100 {what} in {nation} were in the tenth of areas ranked riskiest for {data.years[at]}.
          </p>
          <p>
            With no skill at all it would be 10. {verdict(line)}
          </p>
          <p><b>This is a replay</b>, made in December 2026 from what was known before the year. <a href="#record-method">How it was tested</a></p>
        </div>
        <HundredFires key={`${data.nation}-${kind}`} line={line} what={what} year={data.years[at]} />
      </section>
      <Ranking data={data} kind={kind} at={at} />
      <Totals data={data} kind={kind} at={at} />
      <CouncilRecord data={data} kind={kind} at={at} council={council} onChoose={onCouncil} />
      <Locked data={data} />
      <Method data={data} />
    </>
  );
}

/** The page at /predictions/: what the model would have said for past years, beside the fires that then happened (ADR-017). */
export default function TrackRecord() {
  const [asked, setAsked] = useState(() => parseLink(window.location.search));
  const [nightMode] = useState(storedNightMode);
  const { nation, kind, year, council } = asked;
  const { data, status, error, retry } = useApiResource(`/data/uk-risk/record-1/${nation}.json`, FAILED, { external: true });
  const choose = (change) => setAsked((now) => ({ ...now, ...change }));

  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${formatLink(asked)}${window.location.hash}`);
  }, [asked]);

  return (
    <div className={`record${nightMode ? ' night-mode' : ''}`}>
      <header className="record-head">
        <a className="record-home" href="/"><FireSightMark />Fire Sight</a>
        <a href={council ? `/?place=${council}` : '/'}>Back to the map</a>
      </header>
      <main>
        <h1>Did the predictions hold up?</h1>
        <p className="record-lede">
          Fire Sight ranks every small area of the UK by how many fires to expect. Here its forecasts for five past years stand beside the fires
          that really happened.
        </p>
        <div className="record-choices">
          <Choice label="Nation" options={NATIONS.map(({ id, name }) => ({ id, label: name }))} value={nation} onChoose={(id) => choose({ nation: id, year: null, council: null })} />
          <Choice label="Fires in" options={kindsOf(nation)} value={kind} onChoose={(id) => choose({ kind: id })} />
        </div>
        {status === 'loading' && <p role="status">Loading the predictions…</p>}
        {status === 'error' && <p role="alert">{error} <button type="button" className="record-retry" onClick={retry}>Try again</button></p>}
        {data && (
          <Results data={data} kind={kind} year={year} councilCode={council} onYear={(id) => choose({ year: id })} onCouncil={(code) => choose({ council: code })} />
        )}
      </main>
    </div>
  );
}
