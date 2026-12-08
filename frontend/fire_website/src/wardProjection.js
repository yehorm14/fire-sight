export function shortPeriodLabel(period) {
  if (!period) return 'Baseline';
  const year = period.years?.length === 1 && /^(\d{4})\/(\d{2})(\d{2})$/.exec(period.years[0]);
  return year ? `FY ${year[1]}/${year[3]}` : period.label;
}

export function projectionSummary(prediction, lead) {
  if (!Array.isArray(prediction?.projections)) return null;
  const step = prediction.projections.find((candidate) => candidate?.lead === lead);
  if (!step || !Number.isInteger(step.forecast) || step.forecast < 0) return null;

  const annual = prediction.period_unit === 'financial_year';
  const period = annual && typeof step.financial_year === 'string' && step.financial_year
    ? 'FY ' + step.financial_year
    : annual ? 'Financial-year step ' + lead : 'Sample months ' + (lead - 5) + '–' + lead;
  const units = annual ? 'dwelling fires' : 'sample incidents';
  const uncertainty = prediction.interval_status === 'withheld_after_evaluation'
    ? 'Prediction interval unavailable'
    : Number.isFinite(step.lower) && Number.isFinite(step.upper)
      ? 'Residual range ' + step.lower + '–' + step.upper
      : '';
  return { step, period, units, uncertainty };
}

export function forecastReleaseDescription(prediction) {
  const release = prediction?.forecast_release;
  if (!release) return '';
  const { observation_source: source, boundary, model, issue_date } = release;
  if (![source?.label, source?.method, source?.last_financial_year, boundary?.edition,
    model?.id, model?.version, issue_date].every((value) => typeof value === 'string' || typeof value === 'number')) return '';
  return source.label + ' · ' + source.method + ' (' + boundary.edition + ')'
    + ' · Observations through FY ' + source.last_financial_year
    + ' · Model ' + model.id + ' v' + model.version + ' · Issued ' + issue_date;
}
