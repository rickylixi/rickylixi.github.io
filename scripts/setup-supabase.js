#!/usr/bin/env node
/**
 * Supabase setup helper. Prints SQL; never executes any.
 *
 * Supabase does not expose arbitrary SQL execution through the public anon
 * REST API, so migrations are applied by hand in the Supabase SQL editor
 * (as the postgres role). See supabase/HARDENING.md for the full story,
 * including the checks to run against the live database first.
 *
 *   node scripts/setup-supabase.js                list the sequence
 *   node scripts/setup-supabase.js --print        SQL for the existing database
 *   node scripts/setup-supabase.js --print-empty  SQL for an empty database
 *
 * The two cases differ. An empty database replays every migration in
 * filename order. A database that already has the tables -- created by hand,
 * or with some or all earlier migrations applied -- runs only the last,
 * convergent migration, which is safe to re-run; replaying the earlier ones
 * there fails on 20260214's unguarded constraints and would revert later
 * functions and grants.
 */

const fs = require("fs");
const path = require("path");

const migrationsDir = path.join(__dirname, "..", "supabase", "migrations");

// Filename order, with what each file is for. Kept explicit, and checked
// against the directory below, so a new migration cannot be added without
// this helper and supabase/HARDENING.md being told about it.
const MIGRATIONS = [
  ["20260213_baseline_page_views_and_guestbook.sql",
    "retroactive baseline: the two hand-created tables (empty databases)"],
  ["20260214_guestbook_and_counter_hardening.sql",
    "constraints, request_limits, first RPCs and RLS"],
  ["20260823_increment_page_view_return_count.sql",
    "increment_page_view returns the count"],
  ["20260903_restrict_internal_rate_limit_helpers.sql",
    "rate-limit helpers not callable by clients"],
  ["20261212_fixed_window_rate_limits_and_convergence.sql",
    "fixed windows, slug/link validation, convergent final schema"],
];
const CONVERGENT = MIGRATIONS[MIGRATIONS.length - 1][0];

const onDisk = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
const listed = MIGRATIONS.map(([file]) => file);
if (JSON.stringify(onDisk) !== JSON.stringify(listed)) {
  console.error("supabase/migrations/ does not match the sequence in scripts/setup-supabase.js.");
  console.error(`  on disk: ${onDisk.join(", ")}`);
  console.error(`  listed:  ${listed.join(", ")}`);
  process.exit(1);
}

function print(files) {
  for (const file of files) {
    process.stdout.write(`-- ===== supabase/migrations/${file} =====\n\n`);
    process.stdout.write(fs.readFileSync(path.join(migrationsDir, file), "utf8"));
    process.stdout.write("\n");
  }
}

const args = process.argv.slice(2);

if (args.length === 1 && (args[0] === "--print" || args[0] === "--print-upgrade")) {
  print([CONVERGENT]);
} else if (args.length === 1 && args[0] === "--print-empty") {
  print(listed);
} else if (args.length === 0) {
  console.log("Supabase schema setup is migration-based and applied by hand.");
  console.log("Nothing here connects to Supabase or executes SQL.");
  console.log("");
  console.log("Full sequence, in filename order (supabase/migrations/):");
  for (const [file, purpose] of MIGRATIONS) console.log(`  ${file}\n      ${purpose}`);
  console.log("");
  console.log("Existing database (tables already there, any migration state):");
  console.log(`  run only ${CONVERGENT}`);
  console.log("  It converges the schema and is safe to re-run. Do not replay the");
  console.log("  earlier migrations: 20260214 is not re-runnable and the rest");
  console.log("  would revert the current functions and grants.");
  console.log("");
  console.log("Empty Supabase database:");
  console.log("  run the whole sequence above, in order.");
  console.log("");
  console.log("Print the SQL:");
  console.log("  node scripts/setup-supabase.js --print         existing database");
  console.log("  node scripts/setup-supabase.js --print-empty   empty database");
  console.log("");
  console.log("Before applying anything, see supabase/HARDENING.md for the live");
  console.log("checks (duplicate slugs, existing policies and grants) and limits.");
} else {
  console.error("Usage: node scripts/setup-supabase.js [--print | --print-empty]");
  process.exit(1);
}
