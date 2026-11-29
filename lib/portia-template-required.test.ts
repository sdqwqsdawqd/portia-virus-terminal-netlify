import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classificationOptions } from "./portia-content.ts";
import { emptyTemplateDossier, editTemplateVirus, setTemplateImage } from "./portia-template-dossier.ts";
import { editTemplateReport, emptyTemplateReport, setReportImage } from "./portia-template-report.ts";
import { templateDossierMissing, templateReportMissing, templateRequiredClasses } from "./portia-template-required.ts";
import type { TemplateImage } from "./portia-template-export.ts";

// Owner 2026-11-29: «Шаблон» downloads a file only with the mandatory fields filled, a photo included, in both modes.
const tinyPng: TemplateImage = Object.freeze({ name: "a.png", mime: "image/png", dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 40, height: 20, bytes: 8 });
const ids = (list: { id: string }[]) => list.map((item) => item.id);

test("owner 2026-11-29: an empty virus draft lists the photo first, then name, code, status, the classes and both descriptions", () => {
  const missing = templateDossierMissing(emptyTemplateDossier());
  assert.deepEqual(ids(missing), ["photo", "name", "code", "status", "classification", "external", "physiology"]);
  assert.equal(missing[0].label, "фото");
  assert.equal(missing.find((item) => item.id === "classification")?.label, `классификация (${templateRequiredClasses.length})`);
  for (const item of missing) assert.ok(item.tab === "main" || item.tab === "text", `${item.id} opens a tab of the virus form`);
});

test("owner 2026-11-29: a full virus draft has nothing missing; PPU and mutations stay optional, the transmission «Неизвестно» counts", () => {
  let dossier = editTemplateVirus(emptyTemplateDossier(), (virus) => {
    virus.name = "Гиперион-7"; virus.code = "VX-07"; virus.status = "Изучается"; virus.external = "Слизь"; virus.physiology = "Нервы";
    for (const [key] of templateRequiredClasses) virus.classification[key] = (classificationOptions[key] as readonly { value: string }[])[0].value;
  });
  assert.equal(dossier.virus.classification.transmission, "Неизвестно");
  assert.deepEqual(ids(templateDossierMissing(dossier)), ["photo"], "the photo is mandatory");
  dossier = setTemplateImage(dossier, "infected", tinyPng);
  assert.deepEqual(templateDossierMissing(dossier), []);
  dossier = editTemplateVirus(dossier, (virus) => { virus.classification.mind = ""; virus.classification.behavior = ""; });
  assert.deepEqual(templateDossierMissing(dossier).map((item) => item.label), ["классификация (2)"]);
});

test("owner 2026-11-29: the class item counts the unchosen classes and opens the first of them; blank text counts as missing", () => {
  const dossier = editTemplateVirus(emptyTemplateDossier(), (virus) => { virus.name = "   "; });
  const missing = templateDossierMissing(dossier);
  assert.ok(ids(missing).includes("name"), "spaces are not a name");
  assert.equal(missing.find((item) => item.id === "classification")?.field, templateRequiredClasses[0][1]);
});

test("owner 2026-11-29: an empty report lists the photo and the eleven mandatory fields in form order", () => {
  const missing = templateReportMissing(emptyTemplateReport());
  assert.deepEqual(ids(missing), [
    "photo", "virusNames", "preliminaryClass", "subjectId", "subjectPhysical", "subjectMental", "progress",
    "finalClass", "infectionThreat", "escapeThreat", "bioweapon", "summary",
  ]);
  assert.deepEqual([...new Set(missing.map((item) => item.tab))], ["extra", "virus", "test", "conclusion"]);
});

test("owner 2026-11-29: a filled report has nothing missing; number, subject name, other texts, РП text and dialogue stay optional", () => {
  let report = editTemplateReport(emptyTemplateReport(), (next) => {
    next.virusNames = "Гиперион-7"; next.preliminaryClass = "Гефест"; next.subjectId = "E34"; next.subjectPhysical = "Норма"; next.subjectMental = "Спокоен";
    next.progress = "09:00"; next.finalClass = "Гефест"; next.infectionThreat = "Номос"; next.escapeThreat = "Предупреждение"; next.bioweapon = "no"; next.summary = "Опасен";
  });
  assert.deepEqual(ids(templateReportMissing(report)), ["photo"], "the photo is mandatory");
  report = setReportImage(report, tinyPng);
  assert.deepEqual(templateReportMissing(report), []);
  report = editTemplateReport(report, (next) => { next.bioweapon = ""; });
  assert.deepEqual(ids(templateReportMissing(report)), ["bioweapon"]);
});

test("owner 2026-11-29: the builder downloads only a ready draft and shows «Нужно заполнить» with an opening button per item", () => {
  const code = readFileSync(new URL("../components/portia-template-builder.tsx", import.meta.url), "utf8");
  assert.match(code, /const missing = mode === "virus" \? templateDossierMissing\(dossier\) : templateReportMissing\(report\);/);
  assert.match(code, /if \(exportingRef\.current \|\| readingRef\.current \|\| !ready\) return;/, "runExport refuses a draft with missing fields");
  assert.equal((code.match(/disabled=\{!ready \|\| busy\}/g) ?? []).length, 2, "both download buttons wait for the mandatory fields");
  assert.match(code, /Нужно заполнить:/);
  assert.match(code, /className="template-required-item" onClick=\{\(\) => openMissing\(item\)\}/);
  assert.match(code, /templateExportViolations\(/, "the closed-policy check of the file stays");
});
