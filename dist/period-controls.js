// Values and labels passed to field() come from the fixed control definitions.
export const genreOptions = [
  ['1', 'Genre · coarse'],
  ['2', 'Genre · fine'],
  ['3', 'Genre · very fine'],
]
export const metricOptions = [
  ['minutes', 'Minutes listened'],
  ['streams', 'Qualifying streams'],
]
export const field = (name, label, options) =>
  '<label>' +
  label +
  '<select data-field="' +
  name +
  '">' +
  options
    .map(
      ([value, text]) => '<option value="' + value + '">' + text + '</option>',
    )
    .join('') +
  '</select></label>'
export const monthField = (name, label, ctx, value) =>
  '<label>' +
  label +
  '<input type="month" data-field="' +
  name +
  '" min="' +
  ctx.iso(0) +
  '" max="' +
  ctx.iso(ctx.idx.months.length - 1) +
  '" value="' +
  ctx.iso(value) +
  '"></label>'
export const thresholdField =
  '<label data-threshold hidden>Stream longer than (seconds)<input data-field="seconds" type="number" min="0" step="any" value="30"></label>'
export function controls(container) {
  const inputs = [...container.querySelectorAll('[data-field]')]
  const values = () =>
    Object.fromEntries(inputs.map((el) => [el.dataset.field, el.value]))
  const restore = (saved) => {
    for (const el of inputs) {
      const value = saved?.[el.dataset.field]
      if (value === undefined) continue
      if (
        el.tagName !== 'SELECT' ||
        [...el.options].some((o) => o.value === String(value))
      )
        el.value = value
    }
  }
  return { values, restore }
}
export function validPeriod(ctx, first, last) {
  return (
    Number.isInteger(first) &&
    Number.isInteger(last) &&
    first >= 0 &&
    last < ctx.idx.months.length &&
    first <= last
  )
}
export function thresholdOK(settings) {
  return (
    settings.metric !== 'streams' ||
    (settings.seconds.trim() !== '' &&
      Number.isFinite(+settings.seconds) &&
      +settings.seconds >= 0)
  )
}
