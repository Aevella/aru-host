# Execute the control script's real task admission without system mutations.
$ErrorActionPreference = "Stop"
$root = Join-Path ([IO.Path]::GetTempPath()) "fixture root"
$expectedRunner = Join-Path $root "instances\home\current\run-node.ps1"
$expectedConfig = Join-Path $root "instances\home\config\node.env"
$control = Join-Path (Split-Path -Parent $PSScriptRoot) "aru-selfhostctl-windows.ps1"
. $control -BaseRoot $root -Command help 6>$null
function ConnectHostScheduler { return $fixture }
$fixture=[pscustomobject]@{}
$fixture | Add-Member ScriptMethod GetFolder { return $this }
$fixture | Add-Member ScriptMethod GetTask {
  if($mode -eq "missing"){ throw [System.IO.FileNotFoundException]::new() }
  if($mode -eq "denied"){ throw [System.UnauthorizedAccessException]::new() }
  $action = [pscustomobject]@{Type=0; Path="powershell.exe"; Arguments=('-File "' + $expectedRunner + '" -ConfigFile "' + $expectedConfig + '"')}
  if($mode -eq "conflict"){ $action.Arguments = "other" }
  $actions=[pscustomobject]@{Count=1; Entry=$action}
  $actions | Add-Member ScriptMethod Item { return $this.Entry }
  return [pscustomobject]@{ Definition=[pscustomobject]@{Actions=$actions}; State=4 }
}
$mode="ready"
if((ReadHostTask).State -ne 4){throw "ready failed"}
$mode="missing"
if(ReadHostTask){throw "missing failed"}
foreach($mode in @("denied","conflict")){
  try{ReadHostTask;throw "invalid accepted"}catch{ if($_.Exception.Message -notmatch 'host.task_'){throw} }
}
Write-Output "Task identity, absence and access checks passed"
