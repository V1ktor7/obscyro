import { describe, expect, it } from "vitest";

import { answerPeople, asSeen, correct, describe as describeColumns, differ, edit, entry, freeName, goTo, measure, newDraft, next, putBack, step, stuck, toDay, toNumber, withChanges, type Change, type Row } from "./import-engine";

const DX = ["IRA", "IRA", "IRA", "CHUTE", "SCA"];
/** Fifty made-up visits at two hospitals. */
const visits = (): Row[] =>
  Array.from({ length: 50 }, (_, i) => ({
    Nom_installation: i % 2 ? "Hospital A" : "Hospital B",
    nom: `Exemple ${i}`,
    no_ramq: `EXEJ ${1000 + i} 0000`,
    date_naiss: `${1930 + i}-03-03`,
    arrivee: `2026-12-${String((i % 5) + 10)} 14:20`,
    prio: String((i % 5) + 1),
    quart: i % 3 ? "Jour" : "Nuit",
    dx: DX[i % 5]!,
    duree: `${i},5`,
    note: `vu par ${i} ${"x".repeat(i)}`,
    sortie: "2026-12-20",
  }));
const TODAY = "2026-12-30";
const draft = () => newDraft("visites.csv", visits());
const change = (over: Partial<Change> & { column: string }): Change => ({ action: "set", label: null, role: null, group: null, means: [], ...over });

describe("reading a file", () => {
  it("locks what identifies a person, by the column's name or by its values", () => {
    const { fields } = draft();
    expect(fields.nom!.state).toBe("locked");
    expect(fields.no_ramq!.state).toBe("locked");
    expect(fields.Nom_installation!.role).toBe("hospital");
    const by = (name: string, v: string) => measure(name, Array.from({ length: 20 }, () => ({ [name]: v }))).column.identity;
    expect(by("c1", "TREM 1234 5678")).toMatch(/health number/);
    expect(by("c1", "a.b@chu.ca")).toMatch(/e-mail/);
    expect(by("c1", "514-555-0100")).toMatch(/phone/);
    expect(by("c1", "H4G 2A3")).toMatch(/postal/);
    expect(by("c1", "IRA")).toBeNull();
    // One in twenty is enough.
    expect(measure("c1", [{ c1: "TREM 1234 5678" }, ...Array.from({ length: 19 }, () => ({ c1: "ok" }))]).column.identity).not.toBeNull();
  });

  it("locks social numbers, postal codes and caregivers, whatever the column is called", () => {
    const why = (name: string, ...v: string[]) => measure(name, Array.from({ length: 20 }, (_, i) => ({ [name]: v[i % v.length]! }))).column.identity;
    for (const n of ["nss", "social_security_number", "SocialInsuranceNumber", "no_securite_sociale"]) expect(why(n, "12345")).toMatch(/social number/);
    expect(why("c1", "999-49-3944")).toMatch(/social number/);
    expect(why("c1", "046-454-286")).toMatch(/social number/);
    for (const n of ["cp", "CodePostal", "zipcode"]) expect(why(n, "02368")).toMatch(/lives/);
    for (const n of ["med_resp", "provider_id", "medecin", "Médecin traitant"]) expect(why(n, "P001", "P002")).toMatch(/caregiver/);
    // A count, a kind, a yes or no: nobody is followed.
    for (const n of ["nb_medecin", "nurse_hours", "medecins", "provider_type", "lits_med"]) expect(why(n, "12", "14")).toBeNull();
    expect(why("medecin_famille", "O", "N")).toBeNull();
    // Dates, amounts and codes are not social numbers.
    for (const v of ["2026-12-31", "31-12-2026", "123 456 789", "162673000"]) expect(why("c1", v)).toBeNull();
  });

  it("neither lets a social number out nor shows it to the assistant", () => {
    const d = newDraft("a.csv", Array.from({ length: 40 }, (_, i) => ({ nss: `999-49-394${i % 4}`, quart: i % 2 ? "Jour" : "Nuit" })));
    expect(JSON.stringify([entry(d, TODAY), describeColumns(d)])).not.toContain("999-49");
    expect(stuck(d, "nss")).toMatch(/identifies a person/);
  });

  it("gives each column its role, and asks only about what it cannot tell", () => {
    const { fields: f, people } = draft();
    expect([f.date_naiss!.role, f.arrivee!.role, f.duree!.role, f.quart!.role, f.prio!.role]).toEqual(["age", "when", "number", "category", "category"]);
    expect([f.quart!.state, f.dx!.state, f.prio!.state]).toEqual(["passed", "ask", "ask"]);
    expect([f.note!.state, f.sortie!.state]).toEqual(["out", "out"]);
    expect(people).toBe(true);
  });

  it("reads numbers and dates as written, and never guesses a day from a month", () => {
    expect([toNumber("1 234,5"), toNumber("12"), toNumber("12a")]).toEqual([1234.5, 12, null]);
    expect([toDay("2026-02-30", "ymd"), toDay("28/02/2026", "dmy"), toDay("02/28/2026", "mdy")]).toEqual([null, "2026-02-28", "2026-02-28"]);
    const d = newDraft("a.csv", [{ jour: "01/02/2026" }, { jour: "03/04/2026" }]);
    expect(d.fields.jour!.state).toBe("out");
    expect(d.fields.jour!.note).toMatch(/not guessed/);
  });

  it("asks whether a row is one person when no column says so", () => {
    const d = newDraft("beds.csv", [{ site: "Hospital A", beds: "12" }]);
    expect(next(d, false)).toEqual({ k: "people" });
  });
});

describe("changing and going back", () => {
  it("keeps every step, and a new change forgets what was undone", () => {
    let d = draft();
    d = step(d, "Diagnosis left out", "You", { fields: edit(d.fields, ["dx"], () => ({ state: "out" })) });
    expect(goTo(d, 0).fields.dx!.state).toBe("ask");
    expect(goTo(goTo(d, 0), 1).fields.dx!.state).toBe("out");
    const other = step(goTo(d, 0), "Other", "You", {});
    expect(other.steps.map((s) => s.t)).toEqual(["As it was read", "Other"]);
  });

  it("gives a column back the state it had, never more", () => {
    let d = draft();
    d = step(d, "out", "You", { fields: edit(d.fields, ["dx"], () => ({ state: "out" })) });
    expect(putBack(d, "dx").dx!.state).toBe("ask");
    expect(stuck(d, "nom")).toMatch(/identifies/);
    expect(stuck(d, "note")).toMatch(/Free text/);
    expect(putBack(d, "nom")).toBe(d.fields);
  });

  it("takes the date from one column when another becomes it", () => {
    const d = draft();
    const f = putBack(d, "sortie");
    expect([f.sortie!.role, f.arrivee!.state]).toEqual(["when", "out"]);
  });
});

describe("the assistant", () => {
  it("is told shapes and shared codes, and nothing of a locked column but its name", () => {
    const d = draft();
    const told = describeColumns(d);
    expect(told.find((c) => c.name === "nom")).toMatchObject({ locked: true, shapes: [], codes: [] });
    expect(told.find((c) => c.name === "dx")!.codes.map((c) => c.code)).toEqual(["IRA", "CHUTE", "SCA"]);
    expect(JSON.stringify(told)).not.toMatch(/Exemple|EXEJ|1930|vu par/);
    const col = (n: string) => d.columns.find((c) => c.name === n)!;
    expect([asSeen(col("nom"), "Exemple 1"), asSeen(col("date_naiss"), "1930-03-03"), asSeen(col("dx"), "IRA")]).toEqual(["·····", "0000-00-00", "IRA"]);
  });

  it("cannot unlock an identity, by any action", () => {
    const d = draft();
    for (const action of ["set", "put_back", "leave_out"] as const) {
      expect(withChanges(d, [change({ column: "nom", action, label: "Name", role: "category" })], true).nom).toEqual(d.fields.nom);
    }
  });

  it("proposes: a meaning it gave waits for a person, and a label does not confirm anything", () => {
    const d = draft();
    const f = withChanges(d, [change({ column: "dx", label: "Diagnosis", means: [{ code: "IRA", means: "Respiratory infection" }, { code: "NO", means: "x" }] }), change({ column: "quart", label: "Shift" })], false);
    expect(f.dx).toMatchObject({ state: "ask", label: "Diagnosis", means: { IRA: "Respiratory infection" } });
    expect(f.quart).toMatchObject({ state: "passed", label: "Shift" });
    expect(differ(d.fields, f)).toEqual(["quart", "dx"]);
    expect(withChanges(d, [change({ column: "dx", action: "leave_out" })], true).dx!.state).toBe("out");
  });
});

describe("what enters", () => {
  it("is totals, and never a value that belongs to one person", () => {
    const e = entry(draft(), TODAY);
    expect(JSON.stringify(e.rows)).not.toMatch(/Exemple|EXEJ|-03-03|vu par/);
    expect(e.rows.filter((r) => r.measure === "Count").map((r) => r.value)).toEqual([25, 25]);
    expect(e.rows.every((r) => r.group === "Average" || Number(r.value) >= 5)).toBe(true);
  });

  it("folds small groups so the total does not give them away", () => {
    const rows = [...Array.from({ length: 20 }, () => ({ age: "40", dx: "Common" })), ...Array.from({ length: 6 }, () => ({ age: "40", dx: "Less common" })), { age: "40", dx: "Very rare" }];
    const e = entry(newDraft("a.csv", rows), TODAY);
    const dx = e.rows.filter((r) => r.measure === "Dx");
    // The one rare case joins the six, or 27 minus the rest would say 1.
    expect(dx.map((r) => [r.group, r.value])).toEqual([["Common", 20], ["Other", 7]]);
    expect(JSON.stringify(e.rows)).not.toContain("rare");
  });

  it("drops a hospital and period with fewer than five people", () => {
    const rows = [...Array.from({ length: 9 }, () => ({ site: "Hospital A", age: "40" })), { site: "Hospital B", age: "50" }];
    const e = entry(newDraft("a.csv", rows), TODAY);
    expect(e.rows.some((r) => r.hospital === "Hospital B")).toBe(false);
    expect(e.hidden).toBe(1);
  });

  it("counts an age at the visit, in the group chosen", () => {
    const rows = Array.from({ length: 6 }, () => ({ date_naiss: "1958-12-29", arrivee: "2026-12-28" }));
    const d = newDraft("a.csv", rows);
    const groups = (g: string) => entry({ ...d, fields: correct(d, d.fields, "date_naiss", { group: g }, "ok") }, TODAY).rows.filter((r) => r.measure === "Date naiss").map((r) => r.group);
    expect([groups("5"), groups("10"), groups("wide")]).toEqual([["65 to 69"], ["60 to 69"], ["65 to 74"]]);
  });

  it("lets rows that are not people in as they are, named and translated", () => {
    const d = newDraft("beds.csv", [{ site: "Hospital A", lits: "12", st: "O" }]);
    const f = correct({ ...d, people: false }, d.fields, "st", { label: "Status", means: { O: "Open" } }, "ok");
    expect(entry({ ...d, people: false, fields: f }, TODAY).rows).toEqual([{ Site: "Hospital A", Lits: 12, Status: "Open" }]);
  });
});

it("lets free text in only when rows are not people, and never averages a row number", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), lieu: `Point ${i}`, lits: String(i % 7) }));
  const d = newDraft("a.csv", rows);
  expect([d.fields.lieu!.state, d.fields.id!.state]).toEqual(["out", "out"]);
  expect(answerPeople(d, false).fields.lieu!.state).toBe("passed");
  expect(answerPeople(d, true).fields.lieu!.state).toBe("out");
});

it("never takes the name of a dataset already there", () => {
  expect(freeName("Visites.csv", ["visites", "Visites 2"])).toBe("Visites 3");
  expect(freeName("beds.csv", [])).toBe("beds");
});
