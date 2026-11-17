import { describe, expect, it } from "vitest";
import { databaseUrlShape } from "./databaseUrlShape";

describe("databaseUrlShape", () => {
  it("reads an explicit session-mode pooler port and drops the secret", () => {
    const shape = databaseUrlShape(
      "postgresql://role.project:secret@aws-1-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require",
    );
    expect(shape).toEqual({
      configured: true,
      port: "5432",
      explicit_port: true,
      sslmode: true,
      host_kind: "supabase_pooler",
      mode: "session",
    });
    expect(JSON.stringify(shape)).not.toContain("secret");
    expect(JSON.stringify(shape)).not.toContain("pooler.supabase.com");
  });

  it("does not treat a missing port as 5432", () => {
    const shape = databaseUrlShape(
      "postgresql://role.project:secret@aws-1-eu-west-1.pooler.supabase.com/postgres",
    );
    expect(shape.port).toBeNull();
    expect(shape.explicit_port).toBe(false);
    expect(shape.mode).toBe("pooler_port_omitted");
  });

  it("names transaction mode only when the port is 6543", () => {
    const shared = databaseUrlShape(
      "postgres://role.project:secret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres",
    );
    expect(shared.mode).toBe("transaction");
    expect(shared.host_kind).toBe("supabase_pooler");

    const dedicated = databaseUrlShape(
      "postgresql://postgres:secret@db.example.supabase.co:6543/postgres",
    );
    expect(dedicated.mode).toBe("transaction");
    expect(dedicated.host_kind).toBe("supabase_direct");
  });
});
