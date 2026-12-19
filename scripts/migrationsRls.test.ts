// Every table the migrations create must also have row level security
// switched on by a migration. Everything in `public` is exposed through
// Supabase's Data API with the anon key that ships to the browser, so a
// table without RLS is readable and writable by anyone holding that key
// (see 20261027120000_enable_rls_on_public_tables). Two tables once
// shipped without it (fixed in 20261219080000); this keeps it from
// happening again.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const migrationsDir = path.resolve(__dirname, "../prisma/migrations");

function allMigrationSql(): string {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8"))
    .join("\n");
}

/** Tables a CREATE TABLE statement makes, minus any later dropped. */
function createdTables(sql: string): Set<string> {
  const created = new Set<string>();
  for (const match of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?"(\w+)"/gi)) {
    created.add(match[1]);
  }
  for (const match of sql.matchAll(/DROP TABLE (?:IF EXISTS )?(?:public\.)?"(\w+)"/gi)) {
    created.delete(match[1]);
  }
  return created;
}

/** Tables a migration switches RLS on for: a direct ALTER TABLE, or a
 * name in the array the 20261027120000 migration loops over. */
function rlsTables(sql: string): Set<string> {
  const tables = new Set<string>();
  for (const match of sql.matchAll(/ALTER TABLE (?:public\.)?"(\w+)" ENABLE ROW LEVEL SECURITY/gi)) {
    tables.add(match[1]);
  }
  for (const block of sql.matchAll(/FOREACH \w+ IN ARRAY ARRAY\[([^\]]*)\][\s\S]*?ENABLE ROW LEVEL SECURITY/gi)) {
    for (const name of block[1].matchAll(/'(\w+)'/g)) tables.add(name[1]);
  }
  return tables;
}

describe("migrations: row level security", () => {
  it("switches RLS on for every table the migrations create", () => {
    const sql = allMigrationSql();
    const withRls = rlsTables(sql);
    const missing = [...createdTables(sql)].filter((table) => !withRls.has(table)).sort();
    expect(missing).toEqual([]);
  });

  it("reads tables from both kinds of RLS statement", () => {
    const sql = [
      'CREATE TABLE "A" ();',
      'CREATE TABLE "B" ();',
      'CREATE TABLE "C" ();',
      'ALTER TABLE public."A" ENABLE ROW LEVEL SECURITY;',
      "FOREACH t IN ARRAY ARRAY['B'] LOOP EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);",
    ].join("\n");
    const withRls = rlsTables(sql);
    expect([...createdTables(sql)].filter((table) => !withRls.has(table))).toEqual(["C"]);
  });

  it("ignores a table that a later migration drops", () => {
    expect([...createdTables('CREATE TABLE "Old" ();\nDROP TABLE "Old";')]).toEqual([]);
  });
});
