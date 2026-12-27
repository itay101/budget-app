// Every function the migrations create must have a fixed search_path,
// set in its definition or by a later ALTER FUNCTION. Without one, the
// function looks names up through the caller's search_path (Supabase
// security advisor: function_search_path_mutable). One function once
// shipped without it (fixed in 20261227150000); this keeps it from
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

/** Functions a CREATE FUNCTION statement makes, minus any later dropped. */
function createdFunctions(sql: string): Set<string> {
  const created = new Set<string>();
  for (const match of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?"?(\w+)"?\s*\(/gi)) {
    created.add(match[1]);
  }
  for (const match of sql.matchAll(/DROP FUNCTION (?:IF EXISTS )?(?:public\.)?"?(\w+)"?/gi)) {
    created.delete(match[1]);
  }
  return created;
}

/** Functions given a fixed search_path, in their definition (before the
 * body starts) or by ALTER FUNCTION. */
function pinnedFunctions(sql: string): Set<string> {
  const pinned = new Set<string>();
  for (const match of sql.matchAll(/ALTER FUNCTION (?:public\.)?"?(\w+)"?\s*\([^)]*\)\s*SET search_path/gi)) {
    pinned.add(match[1]);
  }
  for (const match of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?"?(\w+)"?\s*\(([\s\S]*?)AS\s+\$/gi)) {
    if (/SET search_path/i.test(match[2])) pinned.add(match[1]);
  }
  return pinned;
}

describe("migrations: function search_path", () => {
  it("fixes the search_path of every function the migrations create", () => {
    const sql = allMigrationSql();
    const pinned = pinnedFunctions(sql);
    const missing = [...createdFunctions(sql)].filter((name) => !pinned.has(name)).sort();
    expect(missing).toEqual([]);
  });

  it("reads both ways of pinning it", () => {
    const sql = [
      "CREATE FUNCTION public.a() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN END; $$;",
      "CREATE OR REPLACE FUNCTION b() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN END; $$;",
      "CREATE FUNCTION c() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN END; $$;",
      "ALTER FUNCTION public.b() SET search_path = public;",
    ].join("\n");
    const pinned = pinnedFunctions(sql);
    expect([...createdFunctions(sql)].filter((name) => !pinned.has(name))).toEqual(["c"]);
  });

  it("ignores a function that a later migration drops", () => {
    expect([...createdFunctions("CREATE FUNCTION old() RETURNS void AS $$ $$;\nDROP FUNCTION old();")]).toEqual([]);
  });
});
