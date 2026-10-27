// Cover letter for the ESWA submission. Every number below appears in the
// manuscript and is checked by scripts/audit.py.
const fs = require("fs");
const path = require("path");
const { Document, Packer, Paragraph, TextRun, AlignmentType } = require("docx");

const F = "Times New Roman";
const p = (text, opts = {}) => new Paragraph({
  alignment: opts.align || AlignmentType.JUSTIFIED, spacing: { after: opts.after ?? 100, line: 252 },
  children: [new TextRun({ text, font: F, size: 21, bold: opts.bold, italics: opts.italics })],
});
const title = "Safe intent routing for code-mixed English–Hindi desktop assistants: a cost-sensitive deterministic router versus a local large language model";

const body = [
  p("Shashwat Mishra", { align: AlignmentType.LEFT, after: 0, bold: true }),
  p("Parul University, Vadodara, Gujarat, India", { align: AlignmentType.LEFT, after: 0 }),
  p("shashwatmba209@gmail.com", { align: AlignmentType.LEFT, after: 240 }),
  p("[Date of submission]", { align: AlignmentType.LEFT, after: 240 }),
  p("The Editor-in-Chief", { align: AlignmentType.LEFT, after: 0 }),
  p("Expert Systems with Applications", { align: AlignmentType.LEFT, after: 240, italics: true }),
  p("Dear Editor-in-Chief,"),
  p("I am pleased to submit the manuscript “" + title + "” for consideration as an original research article in Expert Systems with Applications."),
  p("Assistants that can operate a personal computer must decide, for every request, whether to act or only to answer. Acting on a question or on a prohibition is costlier than missing an action, yet intent-detection studies usually report accuracy, which weighs both errors equally. The manuscript treats this decision as a cost-sensitive problem for English, Hinglish and Devanagari Hindi users, derives a closed-form cost ratio at which one router overtakes another, and presents the deterministic router of the SMARAN.AI desktop assistant, which includes a lexicon-free normalisation of Devanagari based on Hindi schwa deletion."),
  p("The router is evaluated on two benchmarks of 240 labelled utterances each, the second frozen before the normalisation was written, against three locally hosted 7–8-billion-parameter language models in zero-shot and 12-shot settings, a TF-IDF classifier, a fine-tuned MuRIL model and two cascades. On the held-out set, the router reached 89.6% accuracy with a false-actuation rate of 1.6%; the strongest language model reached 90.4%, a difference that was not significant, but acted on 9.4% of non-action utterances, and the other models and classifiers acted on between 9.4% and 62.2%. Within this benchmark, the router has a lower expected cost than every compared language model, classifier and cascade whenever an unwanted action costs more than 1.6 missed actions. A pre-registered test on three external, human-written corpora (MASSIVE English and Hindi, Hinglish-TOP) bounds this result honestly: there the router missed most actions and the strongest language model was more accurate without acting wrongly more often. The manuscript therefore presents the router as a precise guard for its own domain rather than a general classifier, and reports its weaknesses, namely out-of-domain coverage, Devanagari and typing errors."),
  p("I believe the work fits the journal's scope because it addresses a design decision in a deployed intelligent system, combines a rule-based expert component with statistical and language-model baselines, and offers practitioners a measurable criterion for choosing between them."),
  p("The manuscript is original, has not been published, and is not under consideration elsewhere. As declared in the manuscript, I am the developer of SMARAN.AI, and a generative AI tool was used to assist with drafting, evaluation scripts and benchmark utterances; I have reviewed all content and take full responsibility for it. All reported numbers can be reproduced from the per-item predictions and scripts, which will be made publicly available."),
  p("Thank you for considering this submission."),
  p("Sincerely,", { align: AlignmentType.LEFT, after: 0 }),
  p("Shashwat Mishra", { align: AlignmentType.LEFT, after: 0 }),
];
const doc = new Document({
  sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1247, right: 1247 } } }, children: body }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(path.join(__dirname, "SMARAN_ESWA_cover_letter.docx"), b); console.log("cover letter written"); });
