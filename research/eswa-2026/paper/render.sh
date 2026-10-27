#!/bin/sh
# Rebuild the DOCX, export the PDF with Microsoft Word, and render page
# previews (preview_p*.png) through Word's XPS export, for checking layout.
set -e
cd "$(dirname "$0")"
node build.js
node highlights.js >/dev/null
node cover_letter.js >/dev/null
DIR=$(cygpath -w "$PWD")
powershell -NoProfile -STA -Command "
\$dir='$DIR'
\$w=New-Object -ComObject Word.Application; \$w.Visible=\$false; \$w.DisplayAlerts=0
try {
  \$doc=\$w.Documents.Open(\"\$dir\\SMARAN_ESWA_manuscript.docx\",\$false,\$true); \$doc.Repaginate()
  'pages=' + \$doc.ComputeStatistics(2) + ' words=' + \$doc.ComputeStatistics(0)
  \$doc.ExportAsFixedFormat(\"\$dir\\SMARAN_ESWA_manuscript.pdf\",17,\$false,0,0,1,1,0,\$true,\$true,1,\$true,\$true,\$true); \$doc.ExportAsFixedFormat(\"\$dir\\preview.xps\",18); \$doc.Close(\$false)
  \$h=\$w.Documents.Open(\"\$dir\\SMARAN_ESWA_highlights.docx\",\$false,\$true); \$h.ExportAsFixedFormat(\"\$dir\\SMARAN_ESWA_highlights.pdf\",17,\$false,0,0,1,1,0,\$true,\$true,1,\$true,\$true,\$true); \$h.Close(\$false)
  \$c=\$w.Documents.Open(\"\$dir\\SMARAN_ESWA_cover_letter.docx\",\$false,\$true); \$c.ExportAsFixedFormat(\"\$dir\\SMARAN_ESWA_cover_letter.pdf\",17,\$false,0,0,1,1,0,\$true,\$true,1,\$true,\$true,\$true); 'cover pages=' + \$c.ComputeStatistics(2); \$c.Close(\$false)
} finally { \$w.Quit() }
Add-Type -AssemblyName ReachFramework,PresentationCore,PresentationFramework,WindowsBase
\$x=New-Object System.Windows.Xps.Packaging.XpsDocument(\"\$dir\\preview.xps\",[IO.FileAccess]::Read)
\$pg=\$x.GetFixedDocumentSequence().DocumentPaginator
for(\$i=0;\$i -lt \$pg.PageCount;\$i++){
  \$p=\$pg.GetPage(\$i); \$sc=1.4; \$W=[int](\$p.Size.Width*\$sc); \$H=[int](\$p.Size.Height*\$sc)
  \$dv=New-Object System.Windows.Media.DrawingVisual; \$dc=\$dv.RenderOpen(); \$dc.DrawRectangle([System.Windows.Media.Brushes]::White,\$null,(New-Object System.Windows.Rect(0,0,\$W,\$H))); \$dc.Close()
  \$bmp=New-Object System.Windows.Media.Imaging.RenderTargetBitmap(\$W,\$H,(96*\$sc),(96*\$sc),([System.Windows.Media.PixelFormats]::Pbgra32))
  \$bmp.Render(\$dv); \$bmp.Render(\$p.Visual)
  \$fr=[System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Media.Imaging.BitmapSource]\$bmp)
  \$enc=New-Object System.Windows.Media.Imaging.PngBitmapEncoder; \$enc.Frames.Add(\$fr)
  \$fs=[IO.File]::Create(\"\$dir\\preview_p\$(\$i+1).png\"); \$enc.Save(\$fs); \$fs.Close()
}
\$x.Close()
"
rm -f preview.xps
