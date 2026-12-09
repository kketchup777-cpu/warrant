import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isIssueKey, parseGsn2x, toGsn2x, typeFromId } from '../src/core/gsn2x';
import { AEB_KEYS, aebYaml } from '../src/core/sample';
import type { Diagnostic } from '../src/core/types';

const rules = (ds: Diagnostic[]) => ds.map((d) => `${d.rule}@${d.node ?? '-'}`);

describe('gsn2x parser', () => {
  test('reads flow and block lists', () => {
    const { doc, diagnostics } = parseGsn2x(`G1:
  text: Top
  supportedBy: [S1, "Sn1"]
  inContextOf:
    - C1
    - 'C2'
`);
    assert.deepEqual(diagnostics, []);
    assert.deepEqual(doc.byId.G1.supportedBy, ['S1', 'Sn1']);
    assert.deepEqual(doc.byId.G1.inContextOf, ['C1', 'C2']);
    assert.equal(doc.byId.G1.type, 'Goal');
    assert.equal(doc.byId.G1.line, 1);
  });

  test('keeps line breaks in | and folds > block scalars', () => {
    const { doc, diagnostics } = parseGsn2x(`G1:
  text: |
    first line
    second line
  supportedBy: [S1]
S1:
  text: >
    folded
    into one
  supportedBy: []
`);
    assert.deepEqual(diagnostics, []);
    assert.equal(doc.byId.G1.text, 'first line\nsecond line');
    assert.deepEqual(doc.byId.G1.supportedBy, ['S1']);
    assert.equal(doc.byId.S1.text, 'folded into one');
    assert.deepEqual(doc.byId.S1.supportedBy, []);
  });

  test('unquotes strings and keeps # and : inside quotes', () => {
    const { doc } = parseGsn2x(`G1:
  text: "ODD-2: urban # not a comment"
C1:
  text: 'single quoted'
C2:
  text: "say \\"hi\\""
`);
    assert.equal(doc.byId.G1.text, 'ODD-2: urban # not a comment');
    assert.equal(doc.byId.C1.text, 'single quoted');
    assert.equal(doc.byId.C2.text, 'say "hi"');
  });

  test('ignores full-line and trailing comments', () => {
    const { doc, diagnostics } = parseGsn2x(`# header comment
G1:   # the top claim
  # comment inside an element
  text: Top claim # trailing
  undeveloped: true
`);
    assert.deepEqual(diagnostics, []);
    assert.equal(doc.byId.G1.text, 'Top claim');
    assert.equal(doc.byId.G1.undeveloped, true);
  });

  test('accepts CRLF line endings', () => {
    const { doc, diagnostics } = parseGsn2x('G1:\r\n  text: Top\r\n  undeveloped: true\r\n');
    assert.deepEqual(diagnostics, []);
    assert.equal(doc.byId.G1.text, 'Top');
  });

  test('reads module name and brief', () => {
    const { doc } = parseGsn2x(`module:
  name: AEB
  brief: "Autonomous Emergency Braking, ODD-2"
G1:
  text: Top
`);
    assert.deepEqual(doc.module, { name: 'AEB', brief: 'Autonomous Emergency Braking, ODD-2' });
    assert.equal(doc.nodes.length, 1);
  });

  test('uppercases a valid issue key', () => {
    const { doc, diagnostics } = parseGsn2x('Sn1:\n  text: Report\n  issue: aeb-14\n');
    assert.deepEqual(diagnostics, []);
    assert.equal(doc.byId.Sn1.issue, 'AEB-14');
  });

  test('rejects a malformed issue key with GSN-P01', () => {
    const { doc, diagnostics } = parseGsn2x('Sn1:\n  text: Report\n  issue: not a key\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P01@Sn1']);
    assert.match(diagnostics[0].message, /not a Jira issue key/);
    assert.equal(doc.byId.Sn1.issue, undefined);
  });

  test('issue key helper', () => {
    assert.equal(isIssueKey('AEB-14'), true);
    assert.equal(isIssueKey('A_B2-1'), true);
    assert.equal(isIssueKey('AEB-0'), false);
    assert.equal(isIssueKey('aeb-14'), false);
    assert.equal(isIssueKey('14-AEB'), false);
  });

  test('validates independence levels', () => {
    const good = parseGsn2x('Sn1:\n  text: Review\n  independence: I3\n');
    assert.deepEqual(good.diagnostics, []);
    assert.equal(good.doc.byId.Sn1.independence, 'I3');
    const bad = parseGsn2x('Sn1:\n  text: Review\n  independence: I4\n');
    assert.deepEqual(rules(bad.diagnostics), ['GSN-P01@Sn1']);
    assert.equal(bad.doc.byId.Sn1.independence, undefined);
  });

  test('tab indentation is GSN-P01', () => {
    const { diagnostics } = parseGsn2x('G1:\n\ttext: Top\n');
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].rule, 'GSN-P01');
    assert.equal(diagnostics[0].line, 2);
    assert.match(diagnostics[0].message, /Tabs/);
  });

  test('unparseable lines are GSN-P01', () => {
    const top = parseGsn2x('- G1\n');
    assert.deepEqual(rules(top.diagnostics), ['GSN-P01@-']);
    const inline = parseGsn2x('G1: Top claim\n');
    assert.deepEqual(rules(inline.diagnostics), ['GSN-P01@G1']);
    assert.match(inline.diagnostics[0].hint ?? '', /text: Top claim/);
    const attr = parseGsn2x('G1:\n  text: Top\n  ???\n');
    assert.deepEqual(rules(attr.diagnostics), ['GSN-P01@G1']);
    const stray = parseGsn2x('  text: orphan\n');
    assert.deepEqual(rules(stray.diagnostics), ['GSN-P01@-']);
  });

  test('unterminated flow list is GSN-P01', () => {
    const { diagnostics } = parseGsn2x('G1:\n  text: Top\n  supportedBy: [S1, S2\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P01@G1']);
    assert.match(diagnostics[0].message, /Unterminated/);
  });

  test('unsupported attribute is GSN-P01', () => {
    const { diagnostics } = parseGsn2x('G1:\n  text: Top\n  colour: red\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P01@G1']);
    assert.match(diagnostics[0].message, /Unsupported attribute "colour"/);
  });

  test('a string where a list belongs is GSN-P01', () => {
    const { doc, diagnostics } = parseGsn2x('G1:\n  text: Top\n  supportedBy: S1\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P01@G1']);
    assert.match(diagnostics[0].hint ?? '', /supportedBy: \[S1\]/);
    assert.deepEqual(doc.byId.G1.supportedBy, []);
  });

  test('list item without a list attribute is GSN-P01', () => {
    const { diagnostics } = parseGsn2x('G1:\n  text: Top\n  - S1\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P01@G1']);
  });

  test('duplicate id is GSN-P02', () => {
    const { doc, diagnostics } = parseGsn2x('G1:\n  text: One\nG1:\n  text: Two\n');
    const dup = diagnostics.filter((d) => d.rule === 'GSN-P02');
    assert.deepEqual(rules(dup), ['GSN-P02@G1']);
    assert.equal(dup[0].line, 3);
    assert.equal(doc.nodes.length, 1);
    assert.equal(doc.byId.G1.text, 'One');
  });

  test('unknown prefix and unknown nodeType are GSN-P03', () => {
    const prefix = parseGsn2x('X1:\n  text: What\n');
    assert.deepEqual(rules(prefix.diagnostics), ['GSN-P03@X1']);
    assert.equal(prefix.doc.nodes.length, 0);
    const nt = parseGsn2x('G1:\n  text: Top\n  nodeType: Widget\n');
    assert.deepEqual(rules(nt.diagnostics), ['GSN-P03@G1']);
  });

  test('nodeType overrides the id prefix', () => {
    const { doc, diagnostics } = parseGsn2x('Top:\n  text: Claim\n  nodeType: Goal\n');
    assert.deepEqual(diagnostics, []);
    assert.equal(doc.byId.Top.type, 'Goal');
  });

  test('counter elements CG and CSn are rejected', () => {
    assert.equal(typeFromId('CG1'), undefined);
    assert.equal(typeFromId('CSn1'), undefined);
    assert.equal(typeFromId('C1'), 'Context');
    assert.equal(typeFromId('Sn1'), 'Solution');
    assert.equal(typeFromId('S1'), 'Strategy');
    const { diagnostics } = parseGsn2x('CG1:\n  text: Counter goal\nCSn1:\n  text: Counter evidence\n');
    assert.deepEqual(rules(diagnostics), ['GSN-P03@CG1', 'GSN-P03@CSn1']);
  });

  test('AEB sample round-trips through toGsn2x', () => {
    const first = parseGsn2x(aebYaml(AEB_KEYS));
    assert.deepEqual(first.diagnostics, []);
    const again = parseGsn2x(toGsn2x(first.doc));
    assert.deepEqual(again.diagnostics, []);
    const shape = (d: typeof first.doc) =>
      d.nodes.map((n) => ({ id: n.id, type: n.type, text: n.text, sb: n.supportedBy, ctx: n.inContextOf, und: n.undeveloped, issue: n.issue, ind: n.independence }));
    assert.deepEqual(shape(again.doc), shape(first.doc));
    assert.deepEqual(again.doc.module, first.doc.module);
    assert.equal(again.doc.nodes.length, 25);
  });
});
