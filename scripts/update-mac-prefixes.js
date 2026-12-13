const { writeFile } = require("node:fs/promises");
const path = require("node:path");

const registries = [
  ["https://standards-oui.ieee.org/oui/oui.csv", "MA-L", 6],
  ["https://standards-oui.ieee.org/oui28/mam.csv", "MA-M", 7],
  ["https://standards-oui.ieee.org/oui36/oui36.csv", "MA-S", 9],
];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The IEEE registry CSV contains an unterminated quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function downloadRegistry(url, expectedRegistry, assignmentLength) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(`Could not download ${expectedRegistry} registry (HTTP ${response.status}).`);
  }

  const rows = parseCsv(await response.text());
  const header = rows.shift();
  if (header?.[0] !== "Registry" || header[1] !== "Assignment" || header[2] !== "Organization Name") {
    throw new Error(`The ${expectedRegistry} registry has an unexpected CSV format.`);
  }

  return rows.map((row) => {
    const [registry, assignment, organization] = row;
    if (
      registry !== expectedRegistry
      || !new RegExp(`^[A-F\\d]{${assignmentLength}}$`, "i").test(assignment)
      || !organization
    ) {
      throw new Error(`The ${expectedRegistry} registry contains an invalid entry.`);
    }
    return { registry, assignment: assignment.toUpperCase(), organization };
  });
}

async function main() {
  const records = [];
  for (const [url, registry, assignmentLength] of registries) {
    records.push(...await downloadRegistry(url, registry, assignmentLength));
  }
  records.sort((left, right) =>
    right.assignment.length - left.assignment.length
    || left.assignment.localeCompare(right.assignment));

  const database = {
    source: "IEEE Registration Authority",
    sourceUrl: "https://standards-oui.ieee.org/",
    updated: new Date().toISOString().slice(0, 10),
    records,
  };
  const outputPath = path.join(__dirname, "..", "mac-prefixes.json");
  await writeFile(outputPath, `${JSON.stringify(database)}\n`);
  console.log(`Wrote ${records.length} IEEE MAC prefixes to ${outputPath}.`);
}

main().catch((error) => {
  console.error(`Could not update the MAC prefix database: ${error.message}`);
  process.exitCode = 1;
});
