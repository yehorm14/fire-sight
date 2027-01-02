/** The postcode areas of Great Britain, each with a file of docs/FIND.md. Northern Ireland's postcodes are not open data. */
export const POSTCODE_AREAS = ('AB AL B BA BB BD BH BL BN BR BS CA CB CF CH CM CO CR CT CV CW DA DD DE DG DH DL DN DT DY E EC EH EN EX FK FY G GL GU HA HD HG HP HR HS HU HX '
  + 'IG IP IV KA KT KW KY L LA LD LE LL LN LS LU M ME MK ML N NE NG NN NP NR NW OL OX PA PE PH PL PO PR RG RH RM S SA SE SG SK SL SM SN SO SP SR SS ST SW SY TA TD TF TN TQ TR TS TW UB '
  + 'W WA WC WD WF WN WR WS WV YO ZE').split(' ');
export const NORTHERN_IRELAND = 'BT';

const WHOLE = /^([A-Z]{1,2})(\d[A-Z\d]?)(\d[A-Z]{2})$/;
const BEGUN = /^([A-Z]{1,2})(\d[A-Z\d]?)(\d[A-Z]?)?$/;
/** Three digits in base 36 for each of: the last part of the postcode, its way east and its way north. */
const WORD = 9;
const STEPS = 1e4;

/** What was typed as a postcode, { letters, district, inward, text, whole }, or null if it is none and not the beginning of one. */
export function readPostcode(typed) {
  const text = typed.toUpperCase().replace(/\s+/g, '');
  const whole = WHOLE.exec(text);
  const [, letters, district, inward = ''] = whole ?? BEGUN.exec(text) ?? [];
  return letters ? { letters, district, inward, text: `${letters}${district} ${inward}`.trim(), whole: Boolean(whole) } : null;
}

/** Where a whole postcode is, { at: [lon, lat], council, area }, by the file of its letters, or null if it is not in use. */
export function postcodeAt(file, { district, inward }) {
  const found = file[district];
  for (const [council, areas] of Object.entries(found?.in ?? {})) {
    for (const [area, packed] of Object.entries(areas)) {
      for (let start = 0; start < packed.length; start += WORD) {
        if (packed.startsWith(inward, start)) {
          const [east, north] = [3, 6].map((from) => parseInt(packed.slice(start + from, start + from + 3), 36) / STEPS);
          return { at: [found.at[0] + east, found.at[1] + north], council, area };
        }
      }
    }
  }
  return null;
}
