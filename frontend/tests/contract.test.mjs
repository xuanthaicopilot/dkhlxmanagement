import { test } from 'node:test'
import assert from 'node:assert/strict'
import { client, noteBody, queryString } from '../src/contract.ts'

const lead = {
  id: 4,
  contact: { name: 'QA' },
  version: 'old',
  notes: 'Trước',
  ownerId: 'qa',
  service: 'A1',
  source: 'QA',
  followUpAt: '2026-01-01T12:00:00.0012300',
  status: 'New',
  referralSource: 'L',
  lostReason: '',
}
test('preserve exact API fields and version, not contact or unexpected fields', () => {
  const { id, contact, ...body } = lead
  assert.deepEqual(noteBody(lead, '  Hẹn \n gọi lại  '), { ...body, notes: 'Trước\nHẹn \n gọi lại' })
})
test('no converted, inconsistent, blank, stale or oversized write', () => {
  for (const change of [
    { status: 'Converted' },
    { lostReason: 'X' },
    { status: 'Lost', lostReason: 'A' },
    { version: '' },
  ]) {
    assert.equal(noteBody({ ...lead, ...change }, 'x'), null)
  }
  assert.equal(noteBody(lead, '  '), null)
  assert.equal(noteBody(lead, 'x'.repeat(2994)).notes.length, 3000)
  assert.equal(noteBody(lead, 'x'.repeat(2995)), null)
})
test('supported sorts only and actual page size cannot be overridden', () => {
  const params = new URLSearchParams(
    queryString({
      q: 'Ánh & Mai',
      status: '',
      page: 2,
      filters: { sort: 'scoreAsc', size: 200, session: 8 },
    }),
  )
  assert.deepEqual(Object.fromEntries(params), {
    size: '30',
    q: 'Ánh & Mai',
    status: '',
    page: '2',
    session: '8',
  })
})
test('exactly one PUT with CSRF, no automatic retry after 503', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  await assert.rejects(
    client({ csrf: 'qa' }, new AbortController().signal).save(lead.id, noteBody(lead, 'a')),
    { status: 503 },
  )
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, '/api/leads/4')
  assert.equal(options.method, 'PUT')
  assert.equal(options.headers['X-CSRF-TOKEN'], 'qa')
  assert.equal(options.credentials, 'same-origin')
})
