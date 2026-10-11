import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const script = readFileSync(new URL('../install-scheduled-task.ps1', import.meta.url),'utf8');
const workflow = readFileSync(new URL('../../../.github/workflows/publish-windows-agent.yml', import.meta.url),'utf8');
test('published installer executes the same protected task verifier before replacing files',()=>{
 assert.match(workflow,/Copy-Item "scripts\\windows-agent\\install-scheduled-task.ps1"/);
 assert.equal((workflow.match(/-File "\$PLUGINSDIR\\verify-boot-task.ps1"/g)||[]).length,2);
 assert.ok(workflow.indexOf('boot_task_verified:') < workflow.indexOf('; ── Install program files'));
 assert.doesNotMatch(workflow,/New-ScheduledTaskTrigger -AtLogOn|LogonType Interactive/);
});
test('verification enforces canonical boot/password/limited identity and preserves the existing credential',()=>{
 for(const requirement of ['popdam-render','Password','Limited','MSFT_TaskBootTrigger','IgnoreNew','PT1M','PT0S','RestartCount -eq 3']) assert.ok(script.includes(requirement),requirement);
 assert.ok(script.indexOf('account-password.dpapi') < script.indexOf('New-LocalUser -Name'));
 assert.ok(script.includes('Disable-LocalUser'));
 assert.ok(script.includes('SetSecurityDescriptorSddlForm'));
 assert.doesNotMatch(script,/Remove-Item|net use/);
 assert.ok(script.includes("$candidate.Actions.Count -eq 1"));
});
