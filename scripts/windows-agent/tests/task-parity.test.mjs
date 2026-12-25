import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
const scriptsDir=new URL('../',import.meta.url);
const ps=readFileSync(new URL('../install-scheduled-task.ps1',import.meta.url),'utf8');
const workflow=readFileSync(new URL('../../../.github/workflows/publish-windows-agent.yml',import.meta.url),'utf8');
test('standalone fresh install retains existing interactive capability and no escrow timer',()=>{
 assert.match(ps,/New-ScheduledTaskTrigger -AtLogOn -User \$Username/);
 assert.match(ps,/-LogonType Interactive/);
 assert.doesNotMatch(ps,/New-LocalUser|ProtectedData|Fresh Install Recovery|AddMinutes\(10\)/);
});
test('manual and published installers preserve canonical task before destructive legacy setup',()=>{
 assert.ok(ps.indexOf('Canonical boot task preserved')<ps.indexOf('Unregister-ScheduledTask'));
 for(const flag of ['Password','Limited','MSFT_TaskBootTrigger','IgnoreNew','Convert-TaskDuration'])assert.ok(ps.includes(flag));
 assert.equal((workflow.match(/-File "\$PLUGINSDIR\\setup-task.ps1"/g)||[]).length,3);
 assert.ok(workflow.indexOf('-PreflightOnly')<workflow.indexOf('; ── Install program files'));
 assert.doesNotMatch(workflow.slice(0,workflow.indexOf('Section "Uninstall"')),/New-ScheduledTaskPrincipal|schtasks \/delete \/tn/);
});

test('pre-copy refuses running task/service/process and retains stopped legacy migration',()=>{
 assert.ok(ps.indexOf('Running installation must update')<ps.indexOf('if ($PreflightOnly)'));
 assert.match(ps,/legacyService.Status -ne 'Stopped'/);
 assert.match(ps,/runningNode.Count -gt 0/);
 assert.doesNotMatch(ps,/Stop-Service|Stop-ScheduledTask/);
 assert.match(ps,/nssm remove PopDAMWindowsAgent/);
});

test('silent preflight and managed uninstall stop before destructive operations',()=>{
 assert.match(workflow,/Managed startup preflight failed[^\n]*\/SD IDOK/);
 const uninstall=workflow.slice(workflow.indexOf('Section "Uninstall"'));
 assert.ok(uninstall.indexOf('-UninstallPreflight')<uninstall.indexOf('schtasks /end'));
 assert.match(ps,/if \(\$UninstallPreflight\)/);
 assert.match(ps,/XmlConvert\]::ToTimeSpan/);
 assert.match(ps,/TimeSpan\]::FromMinutes\(1\)/);
});

test('every Windows agent script is marked as UTF-8 for PowerShell 5.1',()=>{
 // Without the mark, 5.1 misreads non-ASCII characters, cannot parse the scripts, and every install stops (#2184).
 const psScripts=readdirSync(scriptsDir).filter((name)=>name.endsWith('.ps1')).sort();
 assert.deepEqual(psScripts,[
  'cleanup-temp.ps1',
  'install-scheduled-task.ps1',
  'install-service.ps1',
  'uninstall-service.ps1',
  'verify-agent.ps1',
 ]);
 for(const name of psScripts){
  const body=readFileSync(new URL(name,scriptsDir),'utf8');
  assert.equal(body.charCodeAt(0),0xFEFF,`${name} must start with a UTF-8 BOM`);
 }
 assert.match(workflow,/powershell -NoProfile[^\n]*setup-task\.ps1/);
});

test('every Windows agent script parses cleanly in Windows PowerShell 5.1',{
 skip:process.platform!=='win32'?'requires Windows PowerShell 5.1':false,
},()=>{
 const dir=fileURLToPath(scriptsDir);
 const psScripts=readdirSync(scriptsDir).filter((name)=>name.endsWith('.ps1')).sort();
 for(const name of psScripts){
  const fullPath=fileURLToPath(new URL(name,scriptsDir)).replace(/'/g,"''");
  const result=spawnSync(
   'powershell.exe',
   ['-NoProfile','-Command',`$t=$null;$e=$null;[System.Management.Automation.Language.Parser]::ParseFile('${fullPath}',[ref]$t,[ref]$e)|Out-Null;if($e.Count -gt 0){$e|ForEach-Object{"$($_.Extent.StartLineNumber): $($_.Message)"};exit 1}`],
   {cwd:dir,encoding:'utf8'},
  );
  assert.equal(result.status,0,`${name} failed PowerShell 5.1 parse: ${result.stdout}${result.stderr}`);
 }
});

test('embedded installer launcher uses ping wait and /UPGRADE preserves existing launcher',()=>{
 const launcherMatch=workflow.match(/<< 'BAT_EOF'\r?\n([\s\S]*?)\r?\n\s*BAT_EOF/);
 assert.ok(launcherMatch,'embedded popdam-launcher.bat block missing');
 const launcher=launcherMatch[1];
 const codeLines=launcher.split(/\r?\n/).filter((line)=>!/^\s*REM\b/i.test(line)).join('\n');
 assert.match(codeLines,/ping -n 6 127\.0\.0\.1 >nul/);
 assert.doesNotMatch(codeLines,/\btimeout\b/i);

 const installMatch=workflow.match(/Section "Install"\r?\n([\s\S]*?)SectionEnd/);
 assert.ok(installMatch,'NSIS Install section missing');
 const installSection=installMatch[1];
 const upgradeJump=installSection.indexOf('StrCmp $UpgradeOnly "1" install_done');
 const launcherCopy=installSection.indexOf('File "popdam-launcher.bat"');
 assert.ok(upgradeJump>=0,'/UPGRADE skip jump missing');
 assert.ok(launcherCopy>upgradeJump,'/UPGRADE must skip overwriting popdam-launcher.bat');
});
