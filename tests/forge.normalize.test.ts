import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { lastTrackedChange, normalizeIssue, toIso, type RawIssue } from '../src/forge/normalize';

const hist = (created: string, ...fields: string[]) => ({ created, items: fields.map((field) => ({ field })) });

function raw(extra: Partial<RawIssue> = {}, fields: RawIssue['fields'] = {}): RawIssue {
  return {
    id: '10100',
    key: 'AEB-14',
    fields: {
      summary: 'HIL campaign R12',
      status: { name: 'Done', statusCategory: { key: 'done' } },
      labels: ['safety-evidence'],
      reporter: { accountId: 'acc-1', displayName: 'J. Lin' },
      created: '2027-01-01T08:00:00.000+0000',
      statuscategorychangedate: '2027-01-02T08:00:00.000+0000',
      ...fields,
    },
    ...extra,
  };
}

describe('normalizeIssue', () => {
  test('Jira +0000 timestamps become ISO Z', () => {
    assert.equal(toIso('2027-01-12T08:01:00.000+0000'), '2027-01-12T08:01:00.000Z');
    assert.equal(toIso('2027-01-12T10:31:00.000+0230'), '2027-01-12T08:01:00.000Z');
    assert.equal(toIso('2027-01-12T08:01:00.000Z'), '2027-01-12T08:01:00.000Z');
    assert.equal(toIso('not a date'), undefined);
    assert.equal(toIso(undefined), undefined);
    assert.equal(toIso(null), undefined);
  });

  test('takes the newest tracked changelog entry', () => {
    const r = raw({
      changelog: {
        histories: [hist('2027-01-03T08:00:00.000+0000', 'status'), hist('2027-01-05T09:30:00.000+0000', 'description'), hist('2027-01-04T08:00:00.000+0000', 'summary')],
      },
    });
    assert.equal(lastTrackedChange(r), '2027-01-05T09:30:00.000Z');
    assert.equal(normalizeIssue(r).lastTrackedChange, '2027-01-05T09:30:00.000Z');
  });

  test('ignores labels, comment and link histories', () => {
    const r = raw({
      changelog: {
        histories: [
          hist('2027-01-03T08:00:00.000+0000', 'resolution'),
          hist('2027-01-08T08:00:00.000+0000', 'labels'),
          hist('2027-01-09T08:00:00.000+0000', 'Comment'),
          hist('2027-01-10T08:00:00.000+0000', 'Link'),
        ],
      },
    });
    assert.equal(lastTrackedChange(r), '2027-01-03T08:00:00.000Z');
  });

  test('a history counts when any of its items is tracked', () => {
    const r = raw({ changelog: { histories: [hist('2027-01-06T08:00:00.000+0000', 'labels', 'Fix Version')] } });
    assert.equal(lastTrackedChange(r), '2027-01-06T08:00:00.000Z');
    const byId = raw({ changelog: { histories: [{ created: '2027-01-07T08:00:00.000+0000', items: [{ fieldId: 'attachment' }] }] } });
    assert.equal(lastTrackedChange(byId), '2027-01-07T08:00:00.000Z');
  });

  test('falls back to the status category date, then created', () => {
    assert.equal(lastTrackedChange(raw({ changelog: { histories: [hist('2027-01-09T08:00:00.000+0000', 'labels')] } })), '2027-01-02T08:00:00.000Z');
    assert.equal(lastTrackedChange(raw({}, { statuscategorychangedate: undefined })), '2027-01-01T08:00:00.000Z');
    assert.equal(lastTrackedChange(raw({}, { statuscategorychangedate: undefined, created: undefined })), undefined);
  });

  test('a newer status category date wins over an older history', () => {
    const r = raw({ changelog: { histories: [hist('2027-01-01T12:00:00.000+0000', 'description')] } });
    assert.equal(lastTrackedChange(r), '2027-01-02T08:00:00.000Z');
  });

  test('links are read from both directions and deduped', () => {
    const n = normalizeIssue(
      raw({}, { issuelinks: [{ inwardIssue: { key: 'AEB-4' } }, { outwardIssue: { key: 'AEB-4' } }, { outwardIssue: { key: 'AEB-31' } }, {}, { inwardIssue: { key: '' } }] }),
    );
    assert.deepEqual(n.links, ['AEB-4', 'AEB-31']);
  });

  test('status category mapping', () => {
    const cat = (key?: string) => normalizeIssue(raw({}, { status: { name: 'X', statusCategory: key === undefined ? undefined : { key } } })).statusCategory;
    assert.equal(cat('new'), 'new');
    assert.equal(cat('indeterminate'), 'indeterminate');
    assert.equal(cat('done'), 'done');
    assert.equal(cat('undefined'), 'indeterminate');
    assert.equal(cat(undefined), 'indeterminate');
  });

  test('copies author, labels and summary', () => {
    const n = normalizeIssue(raw());
    assert.equal(n.key, 'AEB-14');
    assert.equal(n.summary, 'HIL campaign R12');
    assert.equal(n.status, 'Done');
    assert.equal(n.author, 'acc-1');
    assert.equal(n.authorName, 'J. Lin');
    assert.deepEqual(n.labels, ['safety-evidence']);
    assert.equal(n.review, undefined);
  });

  test('missing fields are safe', () => {
    const n = normalizeIssue({});
    assert.deepEqual(n, { key: '', summary: '', status: 'Unknown', statusCategory: 'indeterminate', labels: [], links: [] });
    const nullReporter = normalizeIssue(raw({}, { reporter: null }));
    assert.equal(nullReporter.author, undefined);
    assert.equal('author' in nullReporter, false);
  });
});
