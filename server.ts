// Deployment entry point is the Worker, including local development through Wrangler.
// Original Express implementation is preserved under reference/original/server.ts.
import { spawn } from 'node:child_process';
const cmd=process.platform==='win32'?'npm.cmd':'npm';
const child=spawn(cmd,['run','dev'],{stdio:'inherit',shell:false});
child.on('exit',code=>process.exitCode=code??1);
