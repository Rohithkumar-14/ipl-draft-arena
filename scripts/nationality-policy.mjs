const COUNTRY_ALIASES = new Map([
  ['india', 'India'],
  ['united states', 'United States of America'],
  ['united states of america', 'United States of America'],
  ['usa', 'United States of America'],
  ['u.s.a.', 'United States of America'],
  ['west indies', 'West Indies'],
  ['england', 'England'],
  ['australia', 'Australia'],
  ['south africa', 'South Africa'],
  ['new zealand', 'New Zealand'],
  ['sri lanka', 'Sri Lanka'],
  ['bangladesh', 'Bangladesh'],
  ['afghanistan', 'Afghanistan'],
  ['ireland', 'Ireland'],
  ['netherlands', 'Netherlands'],
  ['pakistan', 'Pakistan'],
  ['zimbabwe', 'Zimbabwe'],
  ['namibia', 'Namibia'],
  ['nepal', 'Nepal'],
  ['united arab emirates', 'United Arab Emirates'],
  ['uae', 'United Arab Emirates'],
])

export function normalizeNationality(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  return COUNTRY_ALIASES.get(value.trim().toLocaleLowerCase('en-US')) || null
}

/** India is domestic under the requested Arena policy; every recognized other country/side is overseas. */
export function classifyNationality(value) {
  const normalized = normalizeNationality(value)
  if (!normalized) return null
  return normalized !== 'India'
}
