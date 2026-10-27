// ESWA asks for 3-5 highlights of at most 85 characters each, as a separate file.
const fs = require("fs");
const path = require("path");
const { Document, Packer, Paragraph, TextRun } = require("docx");

const items = [
  "Act-or-answer routing for desktop assistants is cast as a cost-sensitive decision",
  "A closed-form cost ratio tells when a rule router beats an LLM router",
  "Schwa-based romanisation lets romanised Hindi rules read Devanagari input",
  "In-domain, the router matched the best LLM's accuracy with far fewer wrong actions",
  "On external human-written data the best LLM was more accurate and equally cautious",
];
for (const h of items) if (h.length > 85) throw new Error("too long: " + h);
const doc = new Document({
  numbering: { config: [{ reference: "h", levels: [{ level: 0, format: "bullet", text: "•", alignment: "left", style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] }] },
  sections: [{ children: [
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: "Highlights", bold: true, font: "Times New Roman", size: 28 })] }),
    ...items.map((t) => new Paragraph({ numbering: { reference: "h", level: 0 }, spacing: { after: 120 }, children: [new TextRun({ text: t, font: "Times New Roman", size: 24 })] })),
  ] }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(path.join(__dirname, "SMARAN_ESWA_highlights.docx"), b); console.log(items.map((t) => t.length)); });
