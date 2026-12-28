"use strict";

const fs = require("fs");
const path = require("path");

const MIGRATIONS = path.join(__dirname, "../../supabase/migrations");
const migration = fs.readFileSync(
  path.join(MIGRATIONS, "20261228125000_fix_taster_rpc_email_regex.sql"),
  "utf8"
);

describe("PostgreSQL Taster RPC email validation correction", () => {
  test("patches both effective RPC signatures without replacing their business logic", () => {
    expect(migration).toContain("public.begin_valu_taster_signup(uuid,text,text,text,text,text,text,text,boolean,boolean,text,text,text)");
    expect(migration).toContain("public.submit_taster_with_identity_candidate(uuid,text,text,text,text,jsonb,jsonb,text,text,text,uuid)");
    expect(migration).toContain("pg_catalog.pg_get_functiondef(v_signature)");
    expect(migration).toContain("pg_catalog.replace(v_definition, v_bad_pattern, v_good_pattern)");
    expect(migration).toContain("EXECUTE v_definition");
  });

  test("uses a literal-dot regex and fails closed if the expected legacy pattern is absent or ambiguous", () => {
    expect(migration).toContain("v_good_pattern text := '[.]'");
    expect(migration).toContain("v_occurrences <> 1");
    expect(migration).toContain("pg_catalog.position(v_bad_pattern IN v_definition) > 0");
    expect(migration).toContain("RAISE EXCEPTION");
  });

  test("does not alter participant data, privileges, or unrelated RPCs", () => {
    expect(migration).not.toMatch(/\b(UPDATE|DELETE|TRUNCATE)\s+public\./i);
    expect(migration).not.toMatch(/GRANT\s+/i);
    expect(migration).not.toMatch(/REVOKE\s+/i);
    expect(migration).toContain("COMMENT ON FUNCTION");
  });
});
