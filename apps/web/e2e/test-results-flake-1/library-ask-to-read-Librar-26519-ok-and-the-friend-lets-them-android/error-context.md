# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: library/ask-to-read.spec.ts >> Library >> Reader asks a friend to read a book, and the friend lets them
- Location: e2e/specs/library/ask-to-read.spec.ts:9:3

# Error details

```
Error: /Users/vasylvdovychenko/.nvm/versions/node/v23.5.0/bin/node /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/web/e2e/android-setup.mjs failed:
✔ copy android in 17.87ms
✔ Updating Android plugins in 513.04μs
[info] Found 8 Capacitor plugins for android:
       @aparajita/capacitor-secure-storage@8.0.1
       @capacitor-community/sqlite@8.1.1
       @capacitor/app@8.1.2
       @capacitor/filesystem@8.1.5
       @capacitor/local-notifications@8.3.1
       @capacitor/network@8.0.1
       @capawesome/capacitor-live-update@8.10.0
       @capgo/capacitor-social-login@8.7.13
✔ update android in 27.14ms
[info] Sync finished in 0.101s
adb: failed to install /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk: 
node:internal/errors:983
  const err = new Error(message);
              ^
Error: Command failed: /Users/vasylvdovychenko/Library/Android/sdk/platform-tools/adb install -r /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk
adb: failed to install /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk: 
    at genericNodeError (node:internal/errors:983:15)
    at wrappedFn (node:internal/errors:537:14)
    at checkExecSyncError (node:child_process:882:11)
    at execFileSync (node:child_process:918:15)
    at adb (file:///Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/web/e2e/android-setup.mjs:26:26)
    at file:///Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/web/e2e/android-setup.mjs:75:18
    at ModuleJob.run (node:internal/modules/esm/module_job:272:25)
    at async onImport.tracePromise.__proto__ (node:internal/modules/esm/loader:552:26)
    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:98:5) {
  status: 1,
  signal: null,
  output: [
    null,
    'Performing Streamed Install\n',
    'adb: failed to install /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk: \n'
  ],
  pid: 76662,
  stdout: 'Performing Streamed Install\n',
  stderr: 'adb: failed to install /Users/vasylvdovychenko/projects/textstack/refactor/textstack/apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk: \n'
}
Node.js v23.5.0
```