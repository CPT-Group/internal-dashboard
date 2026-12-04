#!/usr/bin/env node
// Fails when a tracked file looks like a personal-data export. This repo is PUBLIC.
//
// A file fails when it holds 10 or more distinct e-mail addresses outside cptgroup.com, or any
// SSN-shaped value (ddd-dd-dddd). It prints the file, the counts and the rule, never the values.
//
// Why: on 2026-12-03 class-member e-mail addresses (two NOVA-1403 CSV exports) and two .eps files with
// embedded addresses were found in this repo's public history. Removing them meant replacing the
// repository. See AGENTS.md "Personal data never goes in this repo".
//
// usage: node scripts/check-no-pii.mjs          (scans every tracked file at HEAD)
//        node scripts/check-no-pii.mjs --self-test
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const EMAIL_THRESHOLD = 10;
const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_DOMAIN = /(^|\.)cptgroup\.com$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const SSN = /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g;

export function inspect(text) {
  const outside = new Set();
  for (const m of text.matchAll(EMAIL)) {
    if (!ALLOWED_DOMAIN.test(m[1])) outside.add(m[0].toLowerCase());
  }
  const ssnShaped = (text.match(SSN) || []).length;
  return { outsideEmails: outside.size, ssnShaped, fails: outside.size >= EMAIL_THRESHOLD || ssnShaped > 0 };
}

function selfTest() {
  const many = Array.from({ length: EMAIL_THRESHOLD }, (_, i) => `person${i}@example.org`).join('\n');
  const cases = [
    ['10 outside addresses', many, true],
    ['9 outside addresses', many.split('\n').slice(1).join('\n'), false],
    ['staff addresses only', Array.from({ length: 30 }, (_, i) => `dev${i}@cptgroup.com`).join(','), false],
    // Built at runtime so this file does not trip its own SSN rule.
    ['SSN-shaped value', `id,ssn\n1,${['123', '45', '6789'].join('-')}\n`, true],
    ['ISO date is not SSN-shaped', 'released 2026-12-03 and 1234-56-7890', false],
  ];
  let bad = 0;
  for (const [name, text, expected] of cases) {
    const got = inspect(text).fails;
    console.log(`${got === expected ? 'ok  ' : 'FAIL'} ${name}: fails=${got}, expected ${expected}`);
    if (got !== expected) bad += 1;
  }
  process.exit(bad ? 1 : 0);
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest();
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  if (files.length === 0) {
    console.error('check-no-pii: CANNOT CHECK - git ls-files returned no files.');
    process.exit(2);
  }
  const failures = [];
  let scanned = 0;
  for (const file of files) {
    let size;
    try {
      size = statSync(file).size;
    } catch {
      continue; // deleted in the working tree
    }
    if (size > MAX_BYTES) continue;
    scanned += 1;
    const result = inspect(readFileSync(file).toString('latin1'));
    if (result.fails) failures.push({ file, ...result });
  }
  console.log(`check-no-pii: scanned ${scanned} of ${files.length} tracked files.`);
  if (failures.length === 0) {
    console.log('check-no-pii: no personal-data export found.');
    return;
  }
  for (const f of failures) {
    console.error(`FAIL ${f.file}: ${f.outsideEmails} outside e-mail addresses, ${f.ssnShaped} SSN-shaped values`);
  }
  console.error(
    `\ncheck-no-pii: ${failures.length} file(s) look like a personal-data export. This repo is public.\n` +
      'Remove the file from the commit (do not just delete it in a later commit: history is public too).\n' +
      'See AGENTS.md "Personal data never goes in this repo".',
  );
  process.exit(1);
}

main();
