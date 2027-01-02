param([switch]$ReviewLive)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$cli=Get-ChildItem "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/firebase-tools/lib/auth.js" | Select-Object -First 1
if(!$cli){throw 'Firebase CLI login required'}
$env:FBTOOLS=$cli.DirectoryName
$env:TL_SERIES_MODE=if($ReviewLive){'review'}else{'release'}
node --input-type=module -e "import {createRequire} from 'node:module';const req=createRequire(import.meta.url),p=process.env.FBTOOLS;const a=req(p+'/auth.js').getGlobalDefaultAccount();if(!a)throw Error('login required');process.env.GOOGLE_APPLICATION_CREDENTIALS=await req(p+'/defaultCredentials.js').getCredentialPathAsync(a);process.argv.push('--release');if(process.env.TL_SERIES_MODE==='review')process.argv.push('--review-live');await import('./tools/run-series.mjs');"
exit $LASTEXITCODE
