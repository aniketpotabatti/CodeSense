export function specification(name: string) {
  return /(?:^|[./_-])(?:openapi|swagger|schema|asyncapi)(?:[./_-]|$)|\.(?:graphql|gql|proto|prisma|xsd|avsc)$/i.test(
    name,
  );
}

export function executed(report: string) {
  const result = JSON.parse(report);
  if (!Array.isArray(result?.testResults)) throw Error("Expected a Jest or Vitest JSON report.");
  const cases = new Map<string, boolean>();
  for (const suite of result.testResults) {
    if (typeof suite?.name !== "string" || !Array.isArray(suite.assertionResults)) continue;
    for (const item of suite.assertionResults) {
      if (!item?.fullName || !["passed", "failed"].includes(item.status)) continue;
      const id = JSON.stringify([suite.name, item.fullName]);
      if (cases.has(id)) throw Error("Duplicate test identifier.");
      cases.set(id, item.status === "passed");
    }
  }
  if (!cases.size) throw Error("No executed tests in this report.");
  return cases;
}

export function compareRuns(before: Map<string, boolean>, after: Map<string, boolean>) {
  if (!before.size || before.size !== after.size || [...before.keys()].some((k) => !after.has(k)))
    return null;
  return {
    total: before.size,
    before: [...before.values()].filter(Boolean).length,
    after: [...after.values()].filter(Boolean).length,
  };
}
