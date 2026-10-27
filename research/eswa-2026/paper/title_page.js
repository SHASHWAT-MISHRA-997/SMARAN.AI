// Title page for ESWA's double-anonymized review: the author details,
// acknowledgments, CRediT statement and competing-interest declaration are
// kept here and removed from the anonymized manuscript.
const fs = require("fs");
const path = require("path");
const { Document, Packer, Paragraph, TextRun, AlignmentType } = require("docx");

const F = "Times New Roman";
const run = (text, o = {}) => new TextRun({ text, font: F, size: o.size || 24, bold: o.bold, italics: o.italics, superScript: o.sup });
const para = (children, o = {}) => new Paragraph({ alignment: o.align || AlignmentType.LEFT, spacing: { after: o.after ?? 160, line: 300 }, children });

const title = "Safe intent routing for code-mixed English–Hindi desktop assistants: a cost-sensitive deterministic router versus a local large language model";
const body = [
  para([run("Title page", { bold: true, size: 22 })], { after: 240 }),
  para([run(title, { bold: true, size: 28 })], { align: AlignmentType.CENTER, after: 240 }),
  para([run("Shashwat Mishra"), run("a,*", { sup: true })], { align: AlignmentType.CENTER, after: 80 }),
  para([run("a", { sup: true, size: 20 }), run("Parul University, P.O. Limda, Ta. Waghodia, Dist. Vadodara 391760, Gujarat, India", { italics: true, size: 20 })], { align: AlignmentType.CENTER, after: 240 }),
  para([run("* Corresponding author: ", { bold: true }), run("Shashwat Mishra, Parul University, P.O. Limda, Ta. Waghodia, Dist. Vadodara 391760, Gujarat, India. E-mail: shashwatmba209@gmail.com")]),
  para([run("Acknowledgments. ", { bold: true }), run("None.")]),
  para([run("CRediT authorship contribution statement. ", { bold: true }), run("Shashwat Mishra: Conceptualization, Methodology, Software, Investigation, Data curation, Formal analysis, Writing – original draft, Writing – review & editing.")]),
  para([run("Declaration of competing interest. ", { bold: true }), run("The author is the developer of SMARAN.AI, the assistant whose router is evaluated in this paper. The author declares no other known competing financial interests or personal relationships that could have appeared to influence the work reported in this paper.")]),
  para([run("Funding. ", { bold: true }), run("This research did not receive any specific grant from funding agencies in the public, commercial, or not-for-profit sectors.")]),
];
const doc = new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: body }] });
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(path.join(__dirname, "SMARAN_ESWA_title_page.docx"), b); console.log("title page written"); });
