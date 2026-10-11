#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$mutex=New-Object Threading.Mutex($false,'Global\PopDAMFreshInstallRecovery')
$held=$false
try {$held=$mutex.WaitOne(30000)} catch [Threading.AbandonedMutexException] {$held=$true}
if(-not $held){throw 'Recovery lock busy'}
try {
$root = Join-Path $env:ProgramData 'PopDAM-host-recovery'
if (Test-Path (Join-Path $root 'accepted.json')) { exit 0 }
# This recovery applies ONLY to fresh task/account creation. Prior task migration
# must use a separate independently reviewed exact checkpoint.
if (-not (Test-Path (Join-Path $root 'fresh-install.marker'))) { throw 'Not a fresh installation checkpoint' }
New-Item -ItemType File -Path (Join-Path $root 'rolled-back.marker') -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'PopDAM Windows Render Agent' -ErrorAction SilentlyContinue
if ($task) {
    Stop-ScheduledTask -TaskName $task.TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $task.TaskName -Confirm:$false
}
if (Get-LocalUser -Name 'popdam-render' -ErrorAction SilentlyContinue) { Disable-LocalUser -Name 'popdam-render' }
foreach ($saved in (Get-Content (Join-Path $root 'acls.json') -Raw | ConvertFrom-Json)) {
    $acl = Get-Acl -LiteralPath $saved.Path
    $acl.SetSecurityDescriptorSddlForm($saved.Sddl)
    Set-Acl -LiteralPath $saved.Path -AclObject $acl
}
# Keep installed files, protected password and checkpoint recoverable. Never delete.

} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
