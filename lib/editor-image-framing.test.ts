import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// D-63 (20-53): every picture field of the editor offers the visible part of its picture. The fields are lines `<ImageEditorField …` in
// components/portia-editor.tsx and components/portia-editor-dossier.tsx; each carries the three frame attributes on the line of its tag
// (the guard of lib/format-launch.test.ts allows exactly that). Two fields are out on purpose: the photo block of a «Справочник» card page
// (showPreview={false}: it has its own «Расположение и видимая часть фото») and, by the owner's decision of 20-52 (variant b), «Фото сотрудника».

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const fieldLines = (text: string) => text.split("\n").filter((line) => line.includes("<ImageEditorField"));
// 26.1-02: «Фото сотрудника» moved with the employee editor into its seam; it is still one of the eight fields of the editor family.
const editorFamilyFields = () => [...fieldLines(read("components/portia-editor.tsx")), ...fieldLines(read("components/portia-editor-employees.tsx"))];

/** The decision of 20-52 about the employee photo: `employee_framing: a` or `b` in its SUMMARY. */
function employeeFraming(): "a" | "b" {
  const summary = read(".planning/milestones/v1.3-phases/PORTIA-20-security-accessibility-i-priemka-reliza/20-52-SUMMARY.md");
  const found = /^employee_framing:\s*(a|b)\s*$/m.exec(summary)?.[1];
  assert.ok(found === "a" || found === "b", "20-52-SUMMARY.md says employee_framing: a or b");
  return found;
}

const hasFraming = (line: string) => /\sframing=\{/.test(line) && /\sframingBox="(natural|band|tile)"/.test(line) && /\sonFramingChange=\{/.test(line);
const hasNoFraming = (line: string) => !/\s(framing|framingBox|onFramingChange)=/.test(line);

test("D-63: every picture field of the editor file offers the visible part, except the card page photo block and (variant b) the employee photo", () => {
  const lines = editorFamilyFields();
  // Owner 2026-11-26 («База вирусов» is the site itself): the two dossier pictures left the form with it; they are changed on the page (see below).
  // Owner 2026-11-26 («Справочник» is the site itself): the section photo, the cover and the card photo left with its form, changed on the page too.
  // Owner 2026-11-26 («Информация» is the site itself): the article photo left with its form; it is changed on the page (natural frame, see below).
  assert.equal(lines.length, 2, "the editor file and the employee seam have two picture fields");
  const employee = employeeFraming();
  for (const line of lines) {
    const label = /label="([^"]*)"/.exec(line)?.[1] ?? "";
    if (line.includes("showPreview={false}")) assert.ok(hasNoFraming(line), `the card page photo block keeps its own layout editor: ${label}`);
    else if (label === "Фото сотрудника") assert.ok(employee === "a" ? hasFraming(line) : hasNoFraming(line), `the employee photo follows 20-52 (employee_framing: ${employee})`);
    else assert.ok(hasFraming(line), `the field «${label}» carries framing, framingBox and onFramingChange on its tag line`);
  }
  assert.ok(lines.filter(hasFraming).length >= (employee === "a" ? 2 : 1), "the photo of a bin file (and with employees the employee photo) offers the frame");
});

test("D-63: both picture fields of the archived virus editor offer the visible part", () => {
  // Owner 2026-11-26 (batch 11): the third line is the panel of a form field (ImageFormField's own compact field), which hands the attributes through.
  const lines = fieldLines(read("components/portia-editor-dossier.tsx")).filter((line) => !line.includes("showPreview={false} compact"));
  assert.equal(lines.length, 2, "the dossier file holds the two fields of ArchivedVirusEditor");
  for (const line of lines) assert.ok(hasFraming(line), `the archived virus field carries the frame attributes: ${line.slice(0, 80)}`);
});

test("D-63: the frame kinds match the surfaces of the site (band, cover tile, pictures that lie as they are)", () => {
  const lines = editorFamilyFields();
  const kindOf = (label: string) => /\sframingBox="(\w+)"/.exec(lines.find((line) => line.includes(`label="${label}"`)) ?? "")?.[1];
  // Owner 2026-11-26: the section photo and the cover of «Справочник» are changed on the page; their frames are the band and the tile of the site.
  assert.equal(kindOf("Фото раздела"), undefined);
  assert.equal(kindOf("Обложка"), undefined);
  // Owner 2026-11-26: «Фото» of «Информация» is changed on the page («info-photo-url": "natural" below).
  assert.equal(kindOf("Фото"), undefined);
  for (const label of ["Фотография или GIF"]) {
    const kinds = lines.filter((line) => line.includes(`label="${label}"`) && !line.includes("showPreview={false}")).map((line) => /\sframingBox="(\w+)"/.exec(line)?.[1]);
    assert.ok(kinds.length > 0 && kinds.every((kind) => kind === "natural"), `«${label}» is a natural frame`);
  }
  // Owner 2026-11-26: the dossier pictures are changed on the page; their popover is the same field with the natural frame of the site.
  const seam = read("components/portia-editor-live.tsx");
  assert.match(seam, /"virus-infected": "natural"/, "the photo after infection lies as it is");
  assert.match(seam, /"mutation-image": "natural"/, "a mutation picture lies as it is");
  assert.match(seam, /"info-photo-url": "natural"/, "an «Информация» photo lies as it is");
  assert.match(seam, /"guide-section-photo": "band", "guide-card-cover": "tile", "guide-photo-url": "free"/, "a section band, a cover tile, a card photo in a free frame");
  assert.ok(seam.includes("framingBox={frameBoxOf[target.kind]}"), "the page's field carries the frame of its place");
});

test("D-63: ImageEditorField shows the block only for an opened picture with a handler, and drops the frame when the address changes", () => {
  const source = read("components/portia-editor-dossier.tsx");
  assert.match(source, /value && !previewFailed && framingBox && onFramingChange \? <ImageFramingEditor/, "the block needs an address, an opened picture, a kind and a handler");
  assert.match(source, /next !== value && framing && onFramingChange\) onFramingChange\(undefined\)/, "a changed address drops the frame");
  assert.match(source, /addressAtPick\.current = value/, "an upload remembers the address it was picked on");
});

test("D-66: the captions of the block and of its window live in its own file, not in the editor file (D-58); the three sliders of D-63 are gone", () => {
  const block = read("components/portia-image-framing.tsx");
  for (const text of ["Видимая часть", "Изменить", "Положение картинки", "Масштаб", "Во весь кадр", "Как было", "Отмена", "Применить"]) assert.ok(block.includes(text), `«${text}» is in portia-image-framing.tsx`);
  for (const text of ["По горизонтали", "По вертикали"]) assert.equal(block.includes(`"${text}"`) || block.includes(`>${text}<`), false, `«${text}» (a slider of D-63) is gone from portia-image-framing.tsx`);
  const editor = read("components/portia-editor.tsx");
  // «Отмена» is a word of the editor in another place, so it is not checked here.
  for (const text of ["Положение картинки", "Масштаб", "Во весь кадр", "Применить"]) assert.equal(editor.includes(`>${text}<`) || editor.includes(`"${text}"`), false, `«${text}» is not a text of the editor file`);
  const dossier = read("components/portia-editor-dossier.tsx");
  for (const text of ["Положение картинки", "Масштаб", "Применить"]) assert.equal(dossier.includes(`>${text}<`) || dossier.includes(`"${text}"`), false, `«${text}» is not a text of the picture field file`);
});

test("D-66: the block uses the geometry module and the frame format only (no PortiaImage: the template builder shares the picture field)", () => {
  const block = read("components/portia-image-framing.tsx");
  assert.match(block, /from "@\/lib\/image-framing-crop"/, "the geometry comes from lib/image-framing-crop.ts");
  assert.match(block, /from "@\/lib\/image-framing"/, "the preview is made with imageFramingStyles of the site");
  assert.equal(/portia-desktop-media/.test(block), false, "the block does not import PortiaImage");
  assert.equal(/type="range"[^>]*min=\{imageFramingLimits\.position/.test(block), false, "no slider for a position");
});

test("owner 2026-11-26: the dialog «Видимая часть» is drawn into document.body as a floating layer, so the picture rules of the place it is opened from never reach it", () => {
  const block = read("components/portia-image-framing.tsx");
  // Opened from a «Справочник» photo of the live editor it stood inside `.guide-photo`, whose `img { max-width: 100%; max-height: … }` squeezed its two
  // pictures: the picture was stretched on zoom and no longer followed the frame («Заменить» → «Видимая часть» glitched).
  assert.match(block, /import \{ createPortal \} from "react-dom";/);
  assert.match(block, /return createPortal\(<dialog\n\s+ref=\{dialogRef\}\n\s+className="portia-dialog image-framing-dialog"\n\s+data-floating-layer=""/);
  assert.match(block, /<\/dialog>, document\.body\);\n\}\n?$/);
  // the popover it is opened from keeps itself open for a press inside a floating layer
  // owner 2026-11-26 (batch 11): the live popover is the editor's one PopoverPanel (portia-editor-dossier.tsx)
  assert.match(read("components/portia-editor-dossier.tsx"), /closest\("\[data-floating-layer\]"\)\) return;/);
});
