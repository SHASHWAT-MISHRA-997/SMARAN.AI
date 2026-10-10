# Deletes the app usage data the analytics server collected before 1.0.86:
#   installs   - one entry per installation, with the email and name sent at sign-in
#   events-v2  - one entry per event (install, launch, sign-in)
# The website visit counts (web-v1) are not touched.
#
# Run it yourself, from this folder:
#   powershell -ExecutionPolicy Bypass -File .\delete-collected-app-data.ps1
# It shows how many entries there are and deletes nothing until you type DELETE.
# This cannot be undone.

$ErrorActionPreference = 'Stop'
$stores = @('installs', 'events-v2')

$found = @{}
foreach ($store in $stores) {
    # cmd drops npm's notices on stderr; Windows PowerShell would stop on them
    $raw = cmd /c "npx --yes netlify-cli blobs:list $store --json 2>nul"
    $list = @()
    $text = ($raw | Out-String)
    $start = $text.IndexOf('{')          # npm can print notices before the JSON
    if ($start -ge 0) { $list = @(($text.Substring($start) | ConvertFrom-Json).blobs | ForEach-Object { $_.key }) }
    $found[$store] = $list
    Write-Host ("{0,-10} {1} entries" -f $store, $list.Count)
}

$total = ($found.Values | ForEach-Object { $_.Count } | Measure-Object -Sum).Sum
if (-not $total) { Write-Host 'Nothing to delete.'; exit 0 }

$answer = Read-Host "Type DELETE to permanently delete these $total entries"
if ($answer -ne 'DELETE') { Write-Host 'Nothing was deleted.'; exit 0 }

$failed = 0
foreach ($store in $stores) {
    $ok = 0
    foreach ($key in $found[$store]) {
        cmd /c "npx --yes netlify-cli blobs:delete $store `"$key`" --force >nul 2>nul"
        if ($LASTEXITCODE -eq 0) { $ok++ } else { $failed++; Write-Host "Could not delete $store/$key" }
    }
    Write-Host "Deleted $ok of $($found[$store].Count) entries from $store."
}
if ($failed) { Write-Host "$failed entries were not deleted. Run this again to retry them."; exit 1 }
Write-Host 'Done. The app usage data is gone; the website visit counts are unchanged.'
