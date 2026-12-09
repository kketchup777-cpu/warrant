import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { lintGsn, RULES } from '../src/core/lint';
import { AEB_KEYS, aebYaml } from '../src/core/sample';
import { CLASSIC_DRAFT, CLASSIC_FIXED } from './helpers';

const findings = (yaml: string, rule?: string) =>
  lintGsn(yaml)
    .diagnostics.filter((d) => !rule || d.rule === rule)
    .map((d) => `${d.rule}@${d.node ?? '-'}`);

const sorted = (xs: string[]) => [...xs].sort();

describe('GSN linter', () => {
  test('E01 unknown support target', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn9]\n';
    assert.deepEqual(findings(y, 'GSN-E01'), ['GSN-E01@G1']);
    assert.match(lintGsn(y).diagnostics[0].message, /unknown element Sn9/);
  });

  test('E01 self support', () => {
    assert.deepEqual(findings('G1:\n  text: Top\n  supportedBy: [G1, Sn1]\nSn1:\n  text: R\n  issue: X-1\n', 'GSN-E01'), ['GSN-E01@G1']);
  });

  test('E01 same child listed twice', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1, Sn1]\nSn1:\n  text: R\n  issue: X-1\n';
    assert.deepEqual(findings(y, 'GSN-E01'), ['GSN-E01@G1']);
    assert.match(lintGsn(y).diagnostics.find((d) => d.rule === 'GSN-E01')?.message ?? '', /twice/);
  });

  test('E01 context that is supported by something', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1]\n  inContextOf: [C1]\nC1:\n  text: Ctx\n  supportedBy: [Sn1]\nSn1:\n  text: R\n  issue: X-1\n';
    assert.deepEqual(findings(y, 'GSN-E01'), ['GSN-E01@C1']);
  });

  test('E01 inContextOf on a Solution', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1]\n  inContextOf: [C1]\nC1:\n  text: Ctx\nSn1:\n  text: R\n  issue: X-1\n  inContextOf: [C1]\n';
    assert.deepEqual(findings(y, 'GSN-E01'), ['GSN-E01@Sn1']);
  });

  test('E01 inContextOf naming a Goal or an unknown id', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1]\n  inContextOf: [G2, C9]\nG2:\n  text: Other\n  undeveloped: true\nSn1:\n  text: R\n  issue: X-1\n';
    const msgs = lintGsn(y).diagnostics.filter((d) => d.rule === 'GSN-E01').map((d) => d.message);
    assert.equal(msgs.length, 2);
    assert.match(msgs[0], /in context of Goal G2/);
    assert.match(msgs[1], /unknown element C9/);
  });

  test('E02 Solution with children', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1]\nSn1:\n  text: R\n  issue: X-1\n  supportedBy: [G2]\nG2:\n  text: Below\n  undeveloped: true\n';
    assert.deepEqual(findings(y, 'GSN-E02'), ['GSN-E02@Sn1']);
    assert.deepEqual(findings(y, 'GSN-E01'), []);
  });

  test('E03 Context listed as evidence', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1, C1]\nC1:\n  text: Ctx\nSn1:\n  text: R\n  issue: X-1\n';
    assert.deepEqual(findings(y, 'GSN-E03'), ['GSN-E03@G1']);
    assert.match(lintGsn(y).diagnostics.find((d) => d.rule === 'GSN-E03')?.hint ?? '', /Move C1 from supportedBy to inContextOf of G1/);
  });

  test('E04 cycle is reported once', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [G2]\nG2:\n  text: A\n  supportedBy: [G3]\nG3:\n  text: B\n  supportedBy: [G2]\n';
    const e04 = lintGsn(y).diagnostics.filter((d) => d.rule === 'GSN-E04');
    assert.equal(e04.length, 1);
    assert.equal(e04[0].node, 'G2');
    assert.match(e04[0].message, /G2 → G3 → G2/);
  });

  test('E05 Goal without support and not marked undeveloped', () => {
    assert.deepEqual(findings('G1:\n  text: Top\n'), ['GSN-E05@G1']);
    assert.deepEqual(findings('G1:\n  text: Top\n  undeveloped: true\n'), []);
  });

  test('E05 undeveloped Goal that still lists support', () => {
    const y = 'G1:\n  text: Top\n  undeveloped: true\n  supportedBy: [Sn1]\nSn1:\n  text: R\n  issue: X-1\n';
    assert.deepEqual(findings(y), ['GSN-E05@G1']);
  });

  test('E05 second top-level Goal', () => {
    const y = 'G1:\n  text: Top\n  undeveloped: true\nG2:\n  text: Also top\n  undeveloped: true\n';
    assert.deepEqual(findings(y), ['GSN-E05@G2']);
    assert.match(lintGsn(y).diagnostics[0].message, /second top-level Goal/);
  });

  test('E05 top level that is not a Goal', () => {
    assert.deepEqual(findings('S1:\n  text: Strategy only\n  supportedBy: [Sn1]\nSn1:\n  text: R\n  issue: X-1\n'), ['GSN-E05@S1']);
  });

  test('E05 orphan element', () => {
    const y = 'G1:\n  text: Top\n  undeveloped: true\nC9:\n  text: Not cited anywhere\n';
    assert.deepEqual(findings(y), ['GSN-E05@C9']);
  });

  test('E05 when every element is referenced', () => {
    const y = 'G1:\n  text: A\n  supportedBy: [G2]\nG2:\n  text: B\n  supportedBy: [G1]\n';
    const d = lintGsn(y).diagnostics;
    assert.ok(d.some((x) => x.rule === 'GSN-E05' && x.node === undefined && /No top-level Goal/.test(x.message)));
    assert.equal(d.filter((x) => x.rule === 'GSN-E04').length, 1);
  });

  test('E06 empty id from a trailing comma', () => {
    const y = 'G1:\n  text: Top\n  supportedBy: [Sn1, ]\nSn1:\n  text: R\n  issue: X-1\n';
    assert.deepEqual(findings(y), ['GSN-E06@G1']);
    assert.match(lintGsn(y).diagnostics[0].hint ?? '', /stray comma/);
  });

  test('E06 missing text', () => {
    assert.deepEqual(findings('G1:\n  undeveloped: true\n'), ['GSN-E06@G1']);
  });

  test('W01 unbound Solution is a warning, not an error', () => {
    const r = lintGsn('G1:\n  text: Top\n  supportedBy: [Sn1]\nSn1:\n  text: Report\n');
    assert.equal(r.ok, true);
    assert.equal(r.errors, 0);
    assert.equal(r.warnings, 1);
    assert.equal(r.diagnostics[0].rule, 'GSN-W01');
    assert.equal(r.diagnostics[0].severity, 'warning');
    assert.equal(r.diagnostics[0].node, 'Sn1');
  });

  test('every diagnostic carries a non-empty hint and a known rule', () => {
    const drafts = [
      CLASSIC_DRAFT,
      'G1:\n  text: Top\n  supportedBy: [Sn1, Sn1, G1, X9, ]\n  inContextOf: [G2]\nSn1:\n  text: R\nG2:\n  undeveloped: true\n  supportedBy: [C1]\nC1:\n  text: c\n  supportedBy: [Sn1]\n',
      'G1:\n\ttext: tab\nG1:\n  text: dup\nX1:\n  text: x\nG2:\n  colour: red\n  supportedBy: S1\n  issue: bad key\n',
    ];
    let total = 0;
    for (const y of drafts) {
      for (const d of lintGsn(y).diagnostics) {
        total += 1;
        assert.ok(d.hint && d.hint.trim().length > 0, `${d.rule}@${d.node} has no hint`);
        assert.ok(d.rule in RULES, `${d.rule} is not documented`);
      }
    }
    assert.ok(total >= 15, `expected many findings, got ${total}`);
  });

  test('classic invalid draft gives exactly five findings', () => {
    const r = lintGsn(CLASSIC_DRAFT);
    assert.deepEqual(sorted(r.diagnostics.map((d) => `${d.rule}@${d.node}`)), ['GSN-E01@G1', 'GSN-E02@Sn1', 'GSN-E03@G1', 'GSN-E04@G2', 'GSN-E05@G3']);
    assert.equal(r.ok, false);
    assert.equal(r.errors, 5);
    assert.equal(r.warnings, 0);
    assert.equal(r.elements, 7);
  });

  test('findings are sorted by line', () => {
    const lines = lintGsn(CLASSIC_DRAFT).diagnostics.map((d) => d.line ?? 0);
    assert.deepEqual(lines, [...lines].sort((a, b) => a - b));
  });

  test('fixed draft is clean', () => {
    const r = lintGsn(CLASSIC_FIXED);
    assert.equal(r.ok, true);
    assert.equal(r.errors, 0);
    assert.equal(r.warnings, 0);
    assert.deepEqual(r.diagnostics, []);
  });

  test('AEB sample lints clean with 25 elements', () => {
    const r = lintGsn(aebYaml(AEB_KEYS));
    assert.equal(r.ok, true);
    assert.equal(r.errors, 0);
    assert.equal(r.warnings, 0);
    assert.equal(r.elements, 25);
  });

  test('parse errors flow into the report', () => {
    const r = lintGsn('G1:\n  text: Top\n  undeveloped: true\nG1:\n  text: Again\n');
    assert.equal(r.ok, false);
    assert.equal(r.diagnostics[0].rule, 'GSN-P02');
    assert.equal(r.diagnostics[0].line, 4);
  });
});
