import type { FileTab } from "./types.ts";
import type { Attachment } from "./chat.ts";

export function boundedReport(report: string) {
  return report.length <= 3100
    ? report
    : report.slice(0, 1500) + "\n[… middle omitted …]\n" + report.slice(-1550);
}

export function locations(report: string, files: FileTab[]) {
  const results: { file: FileTab; line: number }[] = [];
  for (const row of boundedReport(report).split("\n")) {
    const match =
      /File "([^"]+)", line (\d+)/.exec(row) ??
      /([^\s()]+?\.[a-z\d]+)(?:\(|:)(\d+)(?:[,:]\d+)?/i.exec(row.replaceAll("\\", "/"));
    if (!match) continue;
    const path = match[1].replaceAll("\\", "/").replace(/^\.\//, "");
    const line = Number(match[2]);
    const candidates = files.filter(
      (f) =>
        !f.deleted &&
        (path === f.name || path.endsWith("/" + f.name) || f.name.endsWith("/" + path)),
    );
    const file =
      candidates.find((f) => f.name === path) ??
      (candidates.length === 1 ? candidates[0] : undefined);
    if (
      !file ||
      line < 1 ||
      line > file.content.split("\n").length ||
      results.some((r) => r.file.id === file.id && r.line === line)
    )
      continue;
    results.push({ file, line });
    if (results.length === 8) break;
  }
  return results;
}

export function nearby(file: FileTab, line: number): Attachment {
  const lines = file.content.split("\n");
  let start = line - 1,
    end = line;
  for (let i = 0; i < 4; i++) {
    if (start > 0 && lines.slice(start - 1, end).join("\n").length <= 1100) start--;
    if (end < lines.length && lines.slice(start, end + 1).join("\n").length <= 1100) end++;
  }
  return {
    file,
    name: file.name + " L" + (start + 1) + "–" + end,
    content: lines.slice(start, end).join("\n"),
    offset: start ? lines.slice(0, start).join("\n").length + 1 : 0,
  };
}

export function diagnosis(report: string) {
  let cause =
    "The operation stopped before completing. Check the first failing call in your code and the values passed to it.";
  let fix = "Change only the failing expression after confirming its inputs.";
  let prevent = "Add a regression test for the failing input.";
  if (/AssertionError|Expected:|expect\(|assert\b/i.test(report)) {
    cause =
      "A test expected a different result. Compare the expected and received values and check the fixture.";
    fix =
      "Correct the first calculation or fixture that disagrees with the intended behavior. Keep the assertion intact unless the requirement changed.";
    prevent = "Test the boundary case alongside a known passing input.";
  } else if (/invalid hook call|rendered (more|fewer) hooks/i.test(report)) {
    cause = "React may be calling hooks in a different order on each render.";
    fix = "Call hooks at the top of a component or custom hook before conditional returns.";
    prevent = "Enable the React hooks lint rules and test both render paths.";
  } else if (/TS2322|not assignable to/i.test(report)) {
    cause = "TypeScript found a value whose type does not match the destination.";
    fix = "Convert or narrow the value at the assignment. Check for null or undefined before use.";
    prevent = "Validate inputs at the boundary and keep strict type checking enabled.";
  } else if (/KeyError/i.test(report)) {
    cause = "Python looked up a key that was missing from a mapping.";
    fix =
      "Check the spelling and input data. Use .get() with a fallback only if the key is optional.";
  } else if (/Cannot read properties of (undefined|null)/i.test(report)) {
    cause =
      "The code is reading a property before the object exists. In React this can happen during the first render.";
    fix =
      "Check for missing data before accessing the property and render a loading state if data is pending.";
    prevent = "Test both loading and populated states.";
  } else if (/TypeError|undefined|null/i.test(report)) {
    cause = "A value may have the wrong type or be missing when the failing expression runs.";
    fix = "Inspect the value at the failing line and guard missing values or correct the caller.";
  }
  return (
    "Demo guidance\n\n**Likely cause** " +
    cause +
    "\n\n**Minimal correction** " +
    fix +
    "\n\n**Verify** Repeat the failing command with the same input, then run related tests and the type checker.\n\n**Prevent recurrence** " +
    prevent
  );
}
