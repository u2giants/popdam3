#Requires -RunAsAdministrator
param([string]$InstallDir = 'C:\Program Files\PopDAM\WindowsAgent', [switch]$VerifyOnly, [switch]$PreflightOnly)
$ErrorActionPreference = 'Stop'
$name = 'PopDAM Windows Render Agent'
$account = 'popdam-render'
$task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
function Test-BootTask($candidate) {
    $local = Get-LocalUser -Name $account -ErrorAction SilentlyContinue
    if (-not $local -or -not $local.Enabled) { return $false }
    $admins = Get-LocalGroupMember -SID 'S-1-5-32-544'
    if ($admins | Where-Object { $_.SID -eq $local.SID }) { return $false }
    return $candidate -and $candidate.Principal.UserId -match '(^|\\)popdam-render$' -and
        $candidate.Principal.LogonType -eq 'Password' -and $candidate.Principal.RunLevel -eq 'Limited' -and
        ($candidate.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskBootTrigger' }) -and
        $candidate.Settings.MultipleInstances -eq 'IgnoreNew' -and $candidate.Settings.RestartCount -eq 3 -and
        $candidate.Settings.RestartInterval -eq 'PT1M' -and $candidate.Settings.ExecutionTimeLimit -eq 'PT0S' -and
        $candidate.Actions.Count -eq 1 -and $candidate.Actions[0].Execute -eq (Join-Path $InstallDir 'popdam-launcher.bat') -and
        $candidate.Actions[0].WorkingDirectory -eq $InstallDir
}
if (Test-BootTask $task) { Write-Output 'Canonical boot task preserved'; exit 0 }
if ($task) { throw 'Existing noncompliant task requires reviewed host migration; installer will not change it.' }
if ($PreflightOnly) {
    if (Test-Path (Join-Path $InstallDir 'node.exe')) { throw 'Existing files without compliant task need reviewed migration' }
    if (Get-LocalUser -Name $account -ErrorAction SilentlyContinue) { throw 'Existing account needs credential reconciliation' }
    exit 0
}
if ($VerifyOnly) { throw 'Boot task not provisioned' }
if (Get-LocalUser -Name $account -ErrorAction SilentlyContinue) { throw 'Existing account needs credential reconciliation' }
foreach ($file in 'node.exe','popdam-launcher.bat','dist\index.js') {
    if (-not (Test-Path -LiteralPath (Join-Path $InstallDir $file))) { throw 'Installation prerequisite missing' }
}
$recovery = Join-Path $env:ProgramData 'PopDAM-host-recovery'
if (Test-Path $recovery) { throw 'Existing recovery checkpoint must be reconciled' }
New-Item -ItemType Directory -Path $recovery | Out-Null
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in 'S-1-5-18','S-1-5-32-544') {
    $id = New-Object System.Security.Principal.SecurityIdentifier($sid)
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
}
Set-Acl -LiteralPath $recovery -AclObject $acl
Add-Type -AssemblyName System.Security
$bytes = New-Object byte[] 48
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes); $rng.Dispose()
$password = [Convert]::ToBase64String($bytes) + 'aA1!'
$plainBytes = [Text.Encoding]::UTF8.GetBytes($password)
$protected = [Security.Cryptography.ProtectedData]::Protect($plainBytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[IO.File]::WriteAllBytes((Join-Path $recovery 'account-password.dpapi'),$protected)
[Array]::Clear($plainBytes,0,$plainBytes.Length); [Array]::Clear($bytes,0,$bytes.Length)
# A recoverable password exists before any account/task mutation. Vault escrow
# must consume this protected recovery file through the reviewed canonical lane.
@($InstallDir,(Join-Path $env:ProgramData 'PopDAM'),(Join-Path $InstallDir '.env'),(Join-Path $env:ProgramData 'PopDAM\agent-config.json')) | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object {
    [pscustomobject]@{Path=$_;Sddl=(Get-Acl -LiteralPath $_).Sddl}
} | ConvertTo-Json | Set-Content (Join-Path $recovery 'acls.json')
$mutex=New-Object Threading.Mutex($false,'Global\PopDAMFreshInstallRecovery')
$held=$false
try {$held=$mutex.WaitOne(30000)} catch [Threading.AbandonedMutexException] {$held=$true}
if(-not $held){throw 'Recovery lock busy'}
try {
New-Item -ItemType File -Path (Join-Path $recovery 'fresh-install.marker') | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'rollback-fresh-task.ps1') -Destination (Join-Path $recovery 'rollback.ps1')
$rollbackAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -File "' + (Join-Path $recovery 'rollback.ps1') + '"')
$rollbackTriggers = @(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(10); New-ScheduledTaskTrigger -AtStartup)
$rollbackSettings=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName 'PopDAM Fresh Install Recovery' -Action $rollbackAction -Trigger $rollbackTriggers -Settings $rollbackSettings -User 'SYSTEM' -RunLevel Highest | Out-Null
if (Test-Path (Join-Path $recovery 'rolled-back.marker')) { throw 'Recovery already ran' }
New-LocalUser -Name $account -Password (ConvertTo-SecureString $password -AsPlainText -Force) -PasswordNeverExpires | Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
foreach ($path in @($InstallDir,(Join-Path $env:ProgramData 'PopDAM'))) {
    $current = Get-Acl -LiteralPath $path
    $current.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
    Set-Acl -LiteralPath $path -AclObject $current
}
$configAcl=New-Object Security.AccessControl.DirectorySecurity
$configAcl.SetAccessRuleProtection($true,$false)
foreach($identity in @('SYSTEM','BUILTIN\Administrators',$account)) {
    $rights=if($identity -eq $account){'Modify'}else{'FullControl'}
    $configAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identity,$rights,'ContainerInherit,ObjectInherit','None','Allow')))
}
Set-Acl -LiteralPath (Join-Path $env:ProgramData 'PopDAM') -AclObject $configAcl
foreach ($path in @((Join-Path $InstallDir '.env'),(Join-Path $env:ProgramData 'PopDAM\agent-config.json'))) {
    if (-not (Test-Path -LiteralPath $path)) { continue }
    $fileAcl = New-Object Security.AccessControl.FileSecurity
    $fileAcl.SetAccessRuleProtection($true,$false)
    foreach ($identity in @('SYSTEM','BUILTIN\Administrators',$account)) {
        $rights = if ($identity -eq $account) { if ($path.EndsWith('.env')) { 'Read' } else { 'Modify' } } else { 'FullControl' }
        $fileAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identity,$rights,'Allow')))
    }
    Set-Acl -LiteralPath $path -AclObject $fileAcl
}
$action = New-ScheduledTaskAction -Execute (Join-Path $InstallDir 'popdam-launcher.bat') -WorkingDirectory $InstallDir
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew
$triggers = @(New-ScheduledTaskTrigger -AtStartup; New-ScheduledTaskTrigger -AtLogOn -User $account)
Register-ScheduledTask -TaskName $name -Action $action -Settings $settings -Trigger $triggers -User $account -Password $password -RunLevel Limited | Out-Null
$password = $null
# Exact-task read/run access preserves the agent's self-update restart.
$sid = (Get-LocalUser -Name $account).SID.Value
$service = New-Object -ComObject Schedule.Service
$service.Connect()
$registered = $service.GetFolder('\').GetTask($name)
$sddl = $registered.GetSecurityDescriptor(4)
$security = New-Object Security.AccessControl.RawSecurityDescriptor($sddl)
$ace = New-Object Security.AccessControl.CommonAce([Security.AccessControl.AceFlags]::None,[Security.AccessControl.AceQualifier]::AccessAllowed,0x1200a9,(New-Object Security.Principal.SecurityIdentifier($sid)),$false,$null)
$security.DiscretionaryAcl.InsertAce($security.DiscretionaryAcl.Count,$ace)
$registered.SetSecurityDescriptor($security.GetSddlForm([Security.AccessControl.AccessControlSections]::Access),0)
if (-not (Test-BootTask (Get-ScheduledTask -TaskName $name))) { throw 'Boot task verification failed; protected recovery retained' }
Write-Output 'Boot task installed; protected recovery retained; vault escrow and runtime proof required'

} catch {
    # In-process compensation; executor-loss recovery remains a separate review gate.
    # Fresh-install path never replaces a prior task/account. Recovery files stay.
    $created = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($created -and $created.State -ne 'Running') {
        Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    }
    $user = Get-LocalUser -Name $account -ErrorAction SilentlyContinue
    if ($user) { Disable-LocalUser -Name $account }
    foreach ($saved in (Get-Content (Join-Path $recovery 'acls.json') -Raw | ConvertFrom-Json)) {
        $previous = Get-Acl -LiteralPath $saved.Path
        $previous.SetSecurityDescriptorSddlForm($saved.Sddl)
        Set-Acl -LiteralPath $saved.Path -AclObject $previous
    }
    throw 'Fresh task provisioning failed; account disabled, original ACLs restored, protected recovery retained'
}
finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
