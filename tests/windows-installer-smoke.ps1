# Real-Windows installer smoke. Runs only on a Windows machine (CI runner or
# dev box) with Node.js 22+ available. Exercises the complete current-user
# lifecycle against the real Scheduled Task service, real Host Core boot, and
# real DPAPI: fresh install, manifest identity, pairing link, upgrade with
# previous-release retention, rollback, data-preserving uninstall, reinstall,
# explicit purge, and a provider-secret DPAPI round trip.
param(
  [string]$Instance = "smoke",
  [int]$Port = 8890
)

$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT") { Write-Error "windows-installer-smoke requires Windows"; exit 1 }

& (Join-Path $PSScriptRoot "windows-task-admission.test.ps1")
$selfhost = Split-Path -Parent $PSScriptRoot
$baseRoot = Join-Path ([IO.Path]::GetTempPath()) ("aru-windows-smoke-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$installer = Join-Path $selfhost "install-windows.ps1"
$taskName = "Aru Host ($Instance)"
$instanceRoot = Join-Path $baseRoot "instances\$Instance"
$failures = 0
$unicodeLabel = "Windows Smoke " + [char]0x4E2D + [char]0x6587

function Check([string]$label, [bool]$condition) {
  if ($condition) { Write-Host "ok: $label" }
  else { Write-Host "FAIL: $label"; $script:failures += 1 }
}

function Cleanup {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
    -Instance $Instance -BaseRoot $baseRoot -Uninstall -PurgeData *> $null
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $baseRoot -Recurse -Force -ErrorAction SilentlyContinue
}

try {
  # 0. Host Core modules parse.
  $modules = Get-ChildItem -LiteralPath $selfhost -Filter "*.mjs" -File
  foreach ($module in $modules) {
    & node --check $module.FullName
    if ($LASTEXITCODE -ne 0) { Write-Error "node --check failed for $($module.Name)"; exit 1 }
  }
  Write-Host "ok: $($modules.Count) Host Core modules parse"

  # Register failure occurs before Core start: preserve data and allow the same
  # installer to succeed once the external permission condition is repaired.
  # Inject at the COM registration boundary in a disposable payload. Keep
  # task lookup, activation recovery and the next clean install unmodified.
  $registrationSource = Join-Path $baseRoot "registration-failure"
  New-Item -ItemType Directory -Force -Path $registrationSource | Out-Null
  Get-ChildItem -LiteralPath $selfhost -File | Copy-Item -Destination $registrationSource
  $taskTool = Join-Path $registrationSource "aru-selfhostctl-windows.ps1"
  $toolText = [IO.File]::ReadAllText($taskTool)
  $register = '$service.GetFolder("\").RegisterTaskDefinition($taskName, $definition, $flags, $user, $null, 3) | Out-Null'
  if (!$toolText.Contains($register)) { throw "Task registration injection point not found" }
  $denied = @'
[IO.File]::WriteAllText((Join-Path $BaseRoot "registration-denied.marker"), "injected")
  throw "synthetic registration denied"
'@
  [IO.File]::WriteAllText($taskTool, $toolText.Replace($register, $denied))
  $savedPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = "Continue"
    $registrationOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
      -Instance $Instance -BaseRoot $baseRoot -Port $Port -SourceDir $registrationSource 2>&1
    $registrationCode = $LASTEXITCODE
  } finally { $ErrorActionPreference = $savedPreference }
  Check "registration denial was actually injected" (Test-Path (Join-Path $baseRoot "registration-denied.marker"))
  Check "registration failure exits nonzero" ($registrationCode -ne 0)
  Check "registration failure enters activation recovery" (($registrationOutput -join " ") -match "first\s+installation\s+failed")
  Check "registration failure leaves no completed receipt" (-not (Test-Path (Join-Path $instanceRoot "config\install.env")))
  Check "registration failure preserves data directory" (Test-Path (Join-Path $instanceRoot "data"))

  # 1. Fresh install with real task registration and health probe.
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
    -Instance $Instance -BaseRoot $baseRoot -Port $Port -DisplayName $unicodeLabel -SourceDir $selfhost
  Check "fresh install exits 0" ($LASTEXITCODE -eq 0)
  Check "config/node.env exists" (Test-Path (Join-Path $instanceRoot "config\node.env"))
  $nodeEnv = [IO.File]::ReadAllText((Join-Path $instanceRoot "config\node.env"))
  Check "node kind is home-windows" ($nodeEnv -match "(?m)^ARU_NODE_KIND=home-windows$")
  Check "fresh LAN install uses automatic address policy" ($nodeEnv -match "(?m)^ARU_ADDRESS_MODE=automatic-lan$")
  Check "current junction resolves" (Test-Path (Join-Path $instanceRoot "current\server.mjs"))

  $manifest = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/.well-known/aru.json" -TimeoutSec 5
  Check "manifest reachable" ($null -ne $manifest.serverId)
  Check "manifest reports home-windows" ($manifest.nodeKind -eq "home-windows")
  Check "node-workspaces capability enabled" ($manifest.capabilities."node-workspaces".enabled -eq $true)

  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Check "scheduled task registered" ($null -ne $task)
  Check "scheduled task running" ($task.State -eq "Running")

  # 2. Control tool: status, doctor, pairing.
  $control = Join-Path $instanceRoot "current\aru-selfhostctl-windows.ps1"
  $status = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot status
  Check "status names the release" (($status -join "`n") -match "release: host-")
  # The Console uses this command. Verify a real process replacement, not just
  # a successful Scheduled Task API call, while retaining the durable identity.
  $oldHostProcess = (Get-NetTCPConnection -LocalPort $Port -State Listen | Select-Object -First 1).OwningProcess
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot restart
  Check "manual restart exits 0" ($LASTEXITCODE -eq 0)
  $afterRestart = $null
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    try {
      $afterRestart = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/.well-known/aru.json" -TimeoutSec 2
      break
    } catch { Start-Sleep -Seconds 1 }
  }
  Check "manual restart restores the same server identity" ($afterRestart.serverId -eq $manifest.serverId)
  $newHostProcess = (Get-NetTCPConnection -LocalPort $Port -State Listen | Select-Object -First 1).OwningProcess
  Check "manual restart replaces the listening process" ($newHostProcess -ne $oldHostProcess)
  Check "manual restart leaves no old Host process" ($null -eq (Get-Process -Id $oldHostProcess -ErrorAction SilentlyContinue))
  $pairing = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot pairing
  Check "pairing link issued" (($pairing -join "`n") -match "aru://pair\?")
  if ($LASTEXITCODE -ne 0) {
    # Test-only diagnostics. Never expose even disposable pairing credentials.
    Get-Content -LiteralPath (Join-Path $instanceRoot "logs\host.log") -Tail 60 |
      ForEach-Object { $_ -replace '(pairingToken["\s:=]+)[^&,"\s]+', '$1[redacted]' }
    Get-ScheduledTask -TaskName $taskName | Format-List TaskName,State
    Get-ScheduledTaskInfo -TaskName $taskName | Format-List LastRunTime,LastTaskResult,NextRunTime
    Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*$instanceRoot*" } |
      Select-Object Name,ProcessId,ParentProcessId,CreationDate | Format-Table
    Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
      Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table
    throw "Pairing restart failed"
  }
  $pairingAgain = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot pairing
  $firstLink = @($pairing | Where-Object { $_ -match '^aru://pair\?' })
  $nextLink = @($pairingAgain | Where-Object { $_ -match '^aru://pair\?' })
  Check "repeat pairing issues a fresh link" ($nextLink.Count -eq 1 -and $nextLink[0] -notin $firstLink)
  $logText = Get-Content -LiteralPath (Join-Path $instanceRoot "logs\host.log") -Raw
  Check "pairing preserves previous log entries" ($firstLink.Count -eq 1 -and $logText.Contains($firstLink[0]))
  function PairWithLink([string]$link) {
    $token = [Uri]::UnescapeDataString([regex]::Match($link, '[?&]pairingToken=([^&]+)').Groups[1].Value)
    $body = @{ pairingToken = $token; deviceLabel = $unicodeLabel; deviceRole = "host-console" } | ConvertTo-Json
    return Invoke-RestMethod -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$Port/aru/v1/pair" -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body))
  }
  $oldTokenRejected = $false
  try { $null = PairWithLink $firstLink[0] }
  catch { $oldTokenRejected = [int]$_.Exception.Response.StatusCode -eq 401 }
  Check "previous boot pairing token rejected" $oldTokenRejected
  $grant = PairWithLink $nextLink[0]
  # Windows PowerShell 5.1 can decode JSON without a charset as a legacy code page.
  # Decode the response bytes as UTF-8 before comparing the Unicode fixture label.
  $deviceResponse = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/aru/v1/devices" -Headers @{ Authorization = "Bearer $($grant.credentialSecret)" }
  $devices = [Text.Encoding]::UTF8.GetString($deviceResponse.RawContentStream.ToArray()) | ConvertFrom-Json
  Check "fresh pairing grants authenticated access" (@($devices.devices | Where-Object { $_.isCurrent -and $_.label -eq $unicodeLabel }).Count -eq 1)
  # Phone artifact ownership does not require a computer collaborator or driver.
  $headers = @{ Authorization = "Bearer $($grant.credentialSecret)" }
  $sourceIdentity = [Guid]::NewGuid().ToString()
  $identityURL = "http://127.0.0.1:$Port/aru/v1/mobile-collaborator-identities/$sourceIdentity"
  $identityBody = @{ displayName = "Phone identity smoke" } | ConvertTo-Json
  $identity = Invoke-RestMethod -Method Put -Uri $identityURL -Headers $headers -ContentType 'application/json' -Body $identityBody
  Check "phone identity has no computer execution" ($identity.authority -eq 'phone' -and -not $identity.turnExecution)
  $mcpURL = "http://127.0.0.1:$Port/aru/v1/mcp"
  $init = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $mcpURL -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
  $headers['mcp-session-id'] = $init.Headers['mcp-session-id']
  function IdentityTool([string]$name, $arguments) {
    $body = @{ jsonrpc = '2.0'; id = 2; method = 'tools/call'; params = @{ name = $name; arguments = $arguments } } | ConvertTo-Json -Depth 10
    $response = Invoke-RestMethod -Method Post -Uri $mcpURL -Headers $headers -ContentType 'application/json' -Body $body
    if ($response.error -or $response.result.isError) { throw "Identity tool failed: $name" }
    return $response.result.structuredContent
  }
  $project = IdentityTool 'aru_collaborator_project_create' @{ collaboratorId = $identity.collaboratorId; title = 'Driver-free page' }
  $publication = IdentityTool 'aru_collaborator_project_publish' @{ collaboratorId = $identity.collaboratorId; projectId = $project.projectId; expectedRevision = $project.revision; networkAccess = 'none' }
  Check "phone identity publishes a real page over MCP" (-not [string]::IsNullOrWhiteSpace($publication.project.surfaceId))
  Start-Sleep -Seconds 1

  # Reject a damaged-state upgrade before switching releases or restarting.
  Stop-ScheduledTask -TaskName $taskName
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $instanceRoot "current\run-node.ps1") -ConfigFile (Join-Path $instanceRoot "config\node.env") -Stop
  if ($LASTEXITCODE -ne 0) { throw "could not stop fixture Host" }
  $statePath = Join-Path $instanceRoot "data\state.json"
  $stateBytes = [IO.File]::ReadAllBytes($statePath)
  $pointerPath = Join-Path $instanceRoot "current.release"
  $pointerBefore = [IO.File]::ReadAllText($pointerPath)
  try {
    [IO.File]::WriteAllText($statePath, "{broken", [Text.UTF8Encoding]::new($false))
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $instanceRoot "current\run-node.ps1") -ConfigFile (Join-Path $instanceRoot "config\node.env") -LogFile (Join-Path $baseRoot "fatal-state.log")
    Check "fatal state completes supervisor without task retry" ($LASTEXITCODE -eq 0)
    $fatalLog = [IO.File]::ReadAllText((Join-Path $baseRoot "fatal-state.log"))
    Check "fatal state starts only once" (([regex]::Matches($fatalLog, 'starting Host Core')).Count -eq 1)
    Check "fatal state stops automatic restart" ($fatalLog -match 'automatic restart stopped')

    # Windows PowerShell promotes redirected native stderr to an error record.
    # This invocation is expected to fail; capture its exit before restoring Stop.
    $priorErrorAction = $ErrorActionPreference
    try {
      $ErrorActionPreference = "Continue"
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
        -Instance $Instance -BaseRoot $baseRoot -Port $Port -DisplayName $unicodeLabel -SourceDir $selfhost *> (Join-Path $baseRoot "rejected.log")
      $rejectedExit = $LASTEXITCODE
    } finally { $ErrorActionPreference = $priorErrorAction }
    Check "damaged state rejects upgrade" ($rejectedExit -ne 0)
    Check "damage reported explicitly" ([IO.File]::ReadAllText((Join-Path $baseRoot "rejected.log")) -match "host.state_unreadable")
    Check "damaged bytes preserved" ([IO.File]::ReadAllText($statePath) -eq "{broken")
    Check "release pointer preserved" ([IO.File]::ReadAllText($pointerPath) -eq $pointerBefore)
    Check "no old Host restarted" ((Get-ScheduledTask -TaskName $taskName).State -ne "Running")
  } finally {
    [IO.File]::WriteAllBytes($statePath, $stateBytes)
  }

  # 3. Upgrade retains previous release; rollback swaps back and stays healthy.
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
    -Instance $Instance -BaseRoot $baseRoot -Port $Port -DisplayName $unicodeLabel -SourceDir $selfhost
  Check "upgrade exits 0" ($LASTEXITCODE -eq 0)
  $restoredIdentity = Invoke-RestMethod -Method Put -Uri $identityURL -Headers @{ Authorization = "Bearer $($grant.credentialSecret)" } -ContentType 'application/json' -Body $identityBody
  Check "upgrade preserves phone artifact owner" ($restoredIdentity.collaboratorId -eq $identity.collaboratorId)
  Check "previous release retained" (Test-Path (Join-Path $instanceRoot "previous.release"))
  $releaseCount = (Get-ChildItem -LiteralPath (Join-Path $instanceRoot "releases") -Directory).Count
  Check "two release slots exist" ($releaseCount -eq 2)

  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot rollback
  Check "rollback exits 0" ($LASTEXITCODE -eq 0)
  Start-Sleep -Seconds 2
  $manifestAfterRollback = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/.well-known/aru.json" -TimeoutSec 10
  Check "manifest healthy after rollback" ($null -ne $manifestAfterRollback.serverId)
  Check "server identity survives rollback" ($manifestAfterRollback.serverId -eq $manifest.serverId)

  # Candidate startup failure must prove rollback before claiming recovery.
  $brokenSource = Join-Path $baseRoot "broken-source"
  New-Item -ItemType Directory -Force -Path $brokenSource | Out-Null
  Get-ChildItem -LiteralPath $selfhost -File | Copy-Item -Destination $brokenSource
  [IO.File]::WriteAllText((Join-Path $brokenSource "run-node.ps1"), "param([string]`$ConfigFile)`nexit 93`n")
  $savedErrorPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = "Continue"
    $failureOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
      -Instance $Instance -BaseRoot $baseRoot -Port $Port -SourceDir $brokenSource 2>&1
    $failureCode = $LASTEXITCODE
  } finally { $ErrorActionPreference = $savedErrorPreference }
  Check "failed candidate exits nonzero" ($failureCode -ne 0)
  # Windows PowerShell formats native stderr for the console and can wrap
  # a single error message across lines. Preserve it for diagnosis, then match
  # semantic words independently of presentation whitespace.
  $failureText = $failureOutput -join "`n"
  Write-Host "Candidate failure output (verbatim):`n$failureText"
  $recoveryPattern = "previous\s+release\s+restored\s+and\s+healthy"
  Check "rollback is reported healthy only after probe" ($failureText -match $recoveryPattern)
  if ($failureText -match $recoveryPattern -and $failureText -notmatch "previous release restored and healthy") {
    Write-Host "diagnostic: recovery message was wrapped by native stderr formatting"
  }
  $recovered = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/.well-known/aru.json" -TimeoutSec 10
  Check "failed candidate preserves identity" ($recovered.serverId -eq $manifest.serverId)

  # A selected old release is not necessarily a successfully restored service.
  $oldRunner = Join-Path $instanceRoot "current\run-node.ps1"
  $oldRunnerBytes = [IO.File]::ReadAllBytes($oldRunner)
  try {
    [IO.File]::WriteAllText($oldRunner, "param([string]`$ConfigFile)`nexit 94`n")
    try {
      $ErrorActionPreference = "Continue"
      $failureOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
        -Instance $Instance -BaseRoot $baseRoot -Port $Port -SourceDir $brokenSource 2>&1
      $failureCode = $LASTEXITCODE
    } finally { $ErrorActionPreference = $savedErrorPreference }
    Check "unhealthy rollback exits nonzero" ($failureCode -ne 0)
    Check "unhealthy rollback is reported as failed" (($failureOutput -join "`n") -match "recovery health check failed")
  } finally {
    [IO.File]::WriteAllBytes($oldRunner, $oldRunnerBytes)
  }
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot restart
  Check "fixture restores healthy service" ($LASTEXITCODE -eq 0)

  # 4. DPAPI round trip through the real provider secret store.
  $secretStoreUri = ([Uri](Join-Path $selfhost "provider-secret-store.mjs")).AbsoluteUri
  $dpapiProbe = @"
import { createProviderSecretStore } from '$secretStoreUri';
const store = createProviderSecretStore();
const availability = await store.availability();
if (!availability.supported || availability.storage !== 'windows-dpapi') { console.error(availability); process.exit(1); }
const id = 'provider_0000abcd0000';
await store.write(id, 'smoke-secret-value');
if ((await store.read(id)) !== 'smoke-secret-value') { console.error('read mismatch'); process.exit(1); }
await store.remove(id);
if ((await store.read(id)) !== null) { console.error('remove failed'); process.exit(1); }
console.log('dpapi-roundtrip-ok');
"@
  $probePath = Join-Path $baseRoot "dpapi-probe.mjs"
  [IO.File]::WriteAllText($probePath, $dpapiProbe)
  $previousSecretRoot = $env:ARU_WINDOWS_SECRET_ROOT
  try {
    $env:ARU_WINDOWS_SECRET_ROOT = Join-Path $baseRoot "secrets"
    $probeResult = & node $probePath
  } finally {
    $env:ARU_WINDOWS_SECRET_ROOT = $previousSecretRoot
  }
  Check "DPAPI provider-secret round trip" (($probeResult -join "`n") -match "dpapi-roundtrip-ok")

  # 5. Uninstall preserves durable data; purge removes it.
  $dataMarker = Join-Path $instanceRoot "data\state.json"
  Check "durable state exists before uninstall" (Test-Path $dataMarker)
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $control -Instance $Instance -BaseRoot $baseRoot uninstall
  Check "uninstall exits 0" ($LASTEXITCODE -eq 0)
  Check "task removed by uninstall" ($null -eq (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue))
  Check "durable data preserved" (Test-Path $dataMarker)
  Check "releases removed" (-not (Test-Path (Join-Path $instanceRoot "releases")))
  $remainingNames = @(Get-ChildItem -LiteralPath $instanceRoot -Force | Select-Object -ExpandProperty Name)
  Check "current junction removed" ($remainingNames -notcontains "current")
  Check "previous junction removed" ($remainingNames -notcontains "previous")

  # 6. Reinstall over preserved data keeps the server identity.
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
    -Instance $Instance -BaseRoot $baseRoot -Port $Port -DisplayName $unicodeLabel -SourceDir $selfhost
  Check "reinstall exits 0" ($LASTEXITCODE -eq 0)
  $manifestAfterReinstall = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/.well-known/aru.json" -TimeoutSec 10
  Check "server identity survives reinstall" ($manifestAfterReinstall.serverId -eq $manifest.serverId)

  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
    -Instance $Instance -BaseRoot $baseRoot -Uninstall -PurgeData
  Check "purge exits 0" ($LASTEXITCODE -eq 0)
  Check "durable data purged" (-not (Test-Path $dataMarker))
  # With no previous release, failure must never claim restoration.
  try {
    $ErrorActionPreference = "Continue"
    $failureOutput = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer `
      -Instance $Instance -BaseRoot $baseRoot -Port $Port -SourceDir $brokenSource 2>&1
    $failureCode = $LASTEXITCODE
  } finally { $ErrorActionPreference = $savedErrorPreference }
  Check "fresh failed candidate exits nonzero" ($failureCode -ne 0)
  Check "fresh failure identifies absence of previous release" (($failureOutput -join "`n") -match "no previous release exists")
  Check "fresh failure does not claim restored" (($failureOutput -join "`n") -notmatch "previous release restored")
} finally {
  Cleanup
}

if ($failures -gt 0) {
  Write-Error "windows-installer-smoke: $failures check(s) failed"
  exit 1
}
Write-Host "ARU_WINDOWS_INSTALLER_SMOKE_OK"
