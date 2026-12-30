import test from 'node:test'
import assert from 'node:assert/strict'
import { renderNationalityIndicator } from '../src/utils/dom.js'

test('renders Domestic and Overseas indicators from verified stored classification', () => {
  const domestic = renderNationalityIndicator({ overseas_classification_status: 'verified', is_overseas: false })
  assert.match(domestic, /🇮🇳/)
  assert.match(domestic, /aria-label="Domestic"/)
  assert.match(domestic, /title="Domestic"/)

  const overseas = renderNationalityIndicator({ overseas_classification_status: 'verified', is_overseas: true })
  assert.match(overseas, /✈️/)
  assert.match(overseas, /aria-label="Overseas"/)
  assert.match(overseas, /title="Overseas"/)
})

test('does not render an indicator for unresolved or incomplete classifications', () => {
  assert.equal(renderNationalityIndicator({ overseas_classification_status: 'pending', is_overseas: false }), '')
  assert.equal(renderNationalityIndicator({ overseas_classification_status: 'conflict', is_overseas: true }), '')
  assert.equal(renderNationalityIndicator({ overseas_classification_status: 'verified', is_overseas: null }), '')
  assert.equal(renderNationalityIndicator(null), '')
})
