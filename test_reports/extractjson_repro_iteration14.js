// Standalone reproduction of extractJson() from src/lib/site-wp-cli.ts
function extractJson(raw) {
  try {
    JSON.parse(raw);
    return raw;
  } catch (e) {
    const posMatch = e instanceof Error ? e.message.match(/position (\d+)/) : null;
    if (posMatch) {
      const truncated = raw.slice(0, parseInt(posMatch[1], 10));
      try {
        JSON.parse(truncated);
        return truncated;
      } catch {
        // fallthrough
      }
    }
  }
  const start = raw.search(/[[{]/);
  if (start === -1) return raw;
  const closeChar = raw[start] === "[" ? "]" : "}";
  const end = raw.lastIndexOf(closeChar);
  return end === -1 || end < start ? raw : raw.slice(start, end + 1);
}

let pass = 0, fail = 0;
function check(name, input, expectedParsedEqualsJSON) {
  let result;
  try {
    result = extractJson(input);
    const parsed = JSON.parse(result);
    const ok = JSON.stringify(parsed) === JSON.stringify(expectedParsedEqualsJSON);
    if (ok) { pass++; console.log(`PASS: ${name}`); }
    else { fail++; console.log(`FAIL: ${name} -- parsed=${JSON.stringify(parsed)} expected=${JSON.stringify(expectedParsedEqualsJSON)}`); }
  } catch (err) {
    fail++;
    console.log(`FAIL(exception): ${name} -- ${err.message} -- extractJson output=${JSON.stringify(result)}`);
  }
}

// --- iteration_13 original scenarios (5+6) ---
// Trailing garbage, plain text
check("trailing plain text", '[{"a":1}]\nSuccess: done', [{a:1}]);
check("trailing warning text", '{"a":1}\nPHP Warning: deprecated in file.php on line 5', {a:1});
check("leading garbage then array", 'Deprecated: foo() in bar.php\n[{"a":1}]', [{a:1}]);
check("leading garbage then object", 'Warning: bar\n{"a":1}', {a:1});
check("clean json passthrough array", '[{"a":1},{"b":2}]', [{a:1},{b:2}]);
check("clean json passthrough object", '{"x":true}', {x:true});

// --- The adversarial case iteration_13 found ---
check("trailing garbage containing brackets [1]", '[{"a":1}]\nDeprecated in file.php on line [1]', [{a:1}]);
check("trailing garbage containing {invalid}", '{"a":1}\nWarning: {invalid} thing happened', {a:1});
check("trailing garbage with both [ ] and { }", '[{"a":1},{"b":2}]\nNotice: array[0] = {broken}', [{a:1},{b:2}]);

// --- Further edge cases ---
// multiple SyntaxError position hints in sequence / nested truncation
check("nested garbage after truncation still has garbage-like structure", '[1,2,3]\ntrailing [4,5] extra {6:7}', [1,2,3]);

// position 0 edge case - no valid json at all, should just return raw text as-is (no bracket found)
(function() {
  const input = 'not json at all';
  const result = extractJson(input);
  if (result === input) { pass++; console.log("PASS: garbage only, no brackets -> returns raw unchanged"); }
  else { fail++; console.log(`FAIL: garbage only case -> got ${JSON.stringify(result)}`); }
})();

// empty string
try {
  const r = extractJson('');
  console.log(`INFO: empty string -> ${JSON.stringify(r)}`);
} catch (err) {
  console.log(`INFO: empty string threw ${err.message}`);
}

// non-Error exception type simulation: JSON.parse always throws SyntaxError (an Error), so this
// path can't naturally trigger with real JSON.parse. Confirmed the `instanceof Error` guard is defensive-only.
console.log("INFO: JSON.parse always throws SyntaxError (instanceof Error) in V8 - the `e instanceof Error` check is unreachable-false in practice, purely defensive.");

// leading garbage containing brackets (adversarial fallback case - the KNOWN LIMITATION still applies to fallback)
(function() {
  const input = 'Warning: array[0] undefined\n[{"a":1}]';
  const result = extractJson(input);
  try {
    const parsed = JSON.parse(result);
    console.log(`PASS: leading garbage with brackets (fallback works) -> ${JSON.stringify(parsed)}`);
    pass++;
  } catch (err) {
    console.log(`FAIL (expected/known limitation): leading garbage containing brackets breaks fallback bracket-matching -- extractJson returned: ${JSON.stringify(result)} -- error: ${err.message}`);
    fail++;
  }
})();

console.log(`\nRESULTS: pass=${pass} fail=${fail}`);
