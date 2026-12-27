# Exam schedule updater (runs on a PC in Korea; data.go.kr blocks overseas servers)
# 1) Fetch national qualification exam schedules from data.go.kr
# 2) Upload them to GitHub (data/raw/qnet.json) only when something changed
# GitHub Actions then rebuilds and redeploys the site.
# Windows PowerShell 5.1 compatible. Messages are ASCII on purpose.

$ErrorActionPreference = 'Stop'
$Repo    = 'readmalone/exam-schedule'
$Api     = 'https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList'
$Dir     = Join-Path $env:LOCALAPPDATA 'exam-schedule'
$LogFile = Join-Path $Dir 'update.log'
if ($env:EXAM_SCHEDULE_DIR) { $Dir = $env:EXAM_SCHEDULE_DIR; $LogFile = Join-Path $Dir 'update.log' }

function Log($msg) {
  $line = "{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Get-Secret($enc) {
  $sec = ConvertTo-SecureString $enc
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

function Get-Text($url, $headers) {
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [System.Text.Encoding]::UTF8
  if ($headers) { foreach ($k in $headers.Keys) { $wc.Headers.Add($k, $headers[$k]) } }
  try { return $wc.DownloadString($url) }
  catch [System.Net.WebException] {
    $detail = ''
    if ($_.Exception.Response) {
      try { $detail = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch {}
    }
    $host_ = ([uri]$url).Host
    if ($detail.Length -gt 300) { $detail = $detail.Substring(0, 300) }
    throw "[$host_] $($_.Exception.Message) $detail"
  }
  finally { $wc.Dispose() }
}

function Get-Items($key, $year, $extra) {
  $all = @()
  for ($page = 1; $page -lt 50; $page++) {
    # Decoding key is URL-encoded here; an Encoding key (already has %xx) is used as is
    $k = if ($key -match '%[0-9A-Fa-f]{2}') { $key } else { [uri]::EscapeDataString($key) }
    $q = "serviceKey=$k&numOfRows=50&pageNo=$page&dataFormat=json&implYy=$year$extra"
    $j = (Get-Text "$Api`?$q" $null) | ConvertFrom-Json
    $root = if ($j.response) { $j.response } else { $j }
    $hdr = $root.header
    $body = $root.body
    $code = if ($hdr) { [string]$hdr.resultCode } else { '' }
    if ($code -eq '03' -or ($hdr -and [string]$hdr.resultMsg -match 'NODATA|NO_DATA')) { break }   # no data for this query
    if (-not $body -or ($code -and $code -ne '00' -and $code -ne '0')) {
      $raw = ($j | ConvertTo-Json -Depth 6 -Compress)
      if ($raw.Length -gt 400) { $raw = $raw.Substring(0, 400) }
      throw "data.go.kr answered (implYy=$year$extra): $raw"
    }
    $list = $body.items
    # items may be an array or an object { item: [...] }. Never use .item on an array:
    # Windows PowerShell 5.1 then returns the IList.Item method instead of the data.
    if ($list -and -not ($list -is [array]) -and $list.PSObject.Properties['item']) { $list = $list.PSObject.Properties['item'].Value }
    $list = @($list | Where-Object { $_ })
    $all += $list
    $total = [int]$body.totalCount
    if ($all.Count -ge $total -or $list.Count -eq 0) { break }
  }
  return ,$all
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  $cfg   = Get-Content (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
  $key   = (Get-Secret $cfg.serviceKey).Trim()
  $token = (Get-Secret $cfg.githubToken).Trim()
  $gh = @{ 'Authorization' = "Bearer $token"; 'User-Agent' = 'exam-schedule-updater'; 'Accept' = 'application/vnd.github+json' }

  # Exams with a jmCd in manual.json get their own per-item schedule
  $manual = (Get-Text "https://raw.githubusercontent.com/$Repo/main/data/manual.json" $null) | ConvertFrom-Json
  $codes = @($manual.exams | Where-Object { $_.jmCd } | ForEach-Object { [string]$_.jmCd } | Select-Object -Unique)

  $now = (Get-Date).Year
  $data = [ordered]@{}
  foreach ($y in @($now, ($now + 1))) {
    $jm = [ordered]@{}
    foreach ($c in $codes) { $jm[$c] = Get-Items $key $y "&jmCd=$c" }
    $data["$y"] = [ordered]@{
      T  = Get-Items $key $y '&qualgbCd=T'
      S  = Get-Items $key $y '&qualgbCd=S'
      JM = $jm
    }
    Log ("{0}: T {1}, S {2}, jmCd {3}" -f $y, $data["$y"].T.Count, $data["$y"].S.Count, $codes.Count)
  }
  $json = $data | ConvertTo-Json -Depth 10
  $json = $json -replace "`r`n", "`n"

  # Compare with what is on GitHub
  $path = 'data/raw/qnet.json'
  $url  = "https://api.github.com/repos/$Repo/contents/$path"
  $sha = $null; $old = $null
  try {
    $cur = (Get-Text "$url`?ref=main" $gh) | ConvertFrom-Json
    $sha = $cur.sha
    $old = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($cur.content -replace '\s', '')))
  } catch { Log "No existing $path on GitHub (first upload)" }

  if ($old -eq $json) { Log 'No change. Nothing uploaded.'; exit 0 }

  $body = @{ message = "Update exam schedules from data.go.kr $(Get-Date -Format 'yyyy-MM-dd')"; content = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json)); branch = 'main' }
  if ($sha) { $body.sha = $sha }
  Invoke-RestMethod -Method Put -Uri $url -Headers $gh -ContentType 'application/json' -Body ($body | ConvertTo-Json) | Out-Null
  Log 'Uploaded new schedules to GitHub. The site will redeploy in about 1 minute.'
} catch {
  Log ("ERROR: " + $_.Exception.Message)
  exit 1
}
