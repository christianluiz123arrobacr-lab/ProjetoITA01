import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table questoes(id uuid primary key, codigo text, disciplina text, "instituição" text, banca text, ano int, publicada boolean);
    create table resolucoes(questao_id uuid, tipo text, texto text, url_imagem text);
    insert into questoes values
      ('00000000-0000-4000-8000-000000000001','Q1','Física','EEAR','Aeronáutica',2016,true),
      ('00000000-0000-4000-8000-000000000002',' q1 ','Física','EEAR','Aeronáutica',2016,true),
      ('00000000-0000-4000-8000-000000000003','Q2','Matemática','ITA','Aeronáutica',2025,true),
      ('00000000-0000-4000-8000-000000000004','Q3','Física','ENEM','INEP',2026,false),
      ('00000000-0000-4000-8000-000000000005','Q4','Física','IME','Exército',2026,true);
    insert into resolucoes values
      ('00000000-0000-4000-8000-000000000002','texto','Explicação',null),
      ('00000000-0000-4000-8000-000000000002','texto','Outro bloco',null),
      ('00000000-0000-4000-8000-000000000003','imagem','metadados',null),
      ('00000000-0000-4000-8000-000000000004','texto','Privado',null),
      ('00000000-0000-4000-8000-000000000005','imagem',null,'https://example.test/resolution.png');`);
  await db.exec(
    readFileSync("supabase/migrations/202612100001_landing_summary.sql", "utf8")
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("landing marketing aggregate", () => {
  it("counts published questions, suppresses duplicate identities and counts distinct questions with meaningful resolutions", async () => {
    const { rows } = await db.query<{ result: any }>(
      "select public.vet_landing_summary() as result"
    );
    const result = rows[0].result;
    expect(result.questionCount).toBe(3);
    expect(result.resolvedCount).toBe(2);
    expect(result.institutions).toContain("eear");
    expect(result.institutions).not.toContain("enem");
    expect(Object.keys(result).sort()).toEqual([
      "institutions",
      "questionCount",
      "resolvedCount",
    ]);
  });
  it("exposes execution only to the server service role", async () => {
    const { rows } = await db.query<{
      anon: boolean;
      authenticated: boolean;
      service: boolean;
    }>(
      "select has_function_privilege('anon','public.vet_landing_summary()','EXECUTE') anon, has_function_privilege('authenticated','public.vet_landing_summary()','EXECUTE') authenticated, has_function_privilege('service_role','public.vet_landing_summary()','EXECUTE') service"
    );
    expect(rows[0]).toEqual({
      anon: false,
      authenticated: false,
      service: true,
    });
  });
});
