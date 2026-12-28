import { Fragment } from 'react';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);

/**
 * The name breaks after its slashes, which a select cannot do: the real select lies unseen over the text.
 * With `whole` there is a first choice for no ward at all.
 */
export default function WardSelect({ wards, wardId, whole, onSelectWard }) {
  const name = wards.find((ward) => ward.ward_id === wardId)?.ward_name ?? whole ?? '';
  return (
    <div className="city-ward-name">
      <label className="city-visually-hidden" htmlFor="city-ward">Ward</label>
      <p aria-hidden="true">
        {name.split('/').map((part, at) => <Fragment key={part}>{at > 0 && <>/<wbr /></>}{part}</Fragment>)}
      </p>
      <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
        {whole && <option value="">{whole}</option>}
        {[...wards].sort(byName).map((ward) => <option key={ward.ward_id} value={ward.ward_id}>{ward.ward_name}</option>)}
      </select>
    </div>
  );
}
