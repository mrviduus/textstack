import { spawn } from 'node:child_process'

/**
 * Runs a command of the setup (the stack, the Android device) and waits for it. Its output goes through
 * `console.log`, so the terminal and the Test Results panel of an editor show it. The promise rejects with the
 * last lines of the output when the command fails.
 */
export function run(command: string, args: string[], cwd: string): Promise<void> {
  // A debugger of the run must not attach to the build tools that the command starts.
  const { NODE_OPTIONS: _, VSCODE_INSPECTOR_OPTIONS: __, ...env } = process.env
  return new Promise((resolve, reject) => {
    // Its own process group: when the run ends in the middle of a build, the build tools end too.
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const end = () => { try { process.kill(-child.pid!) } catch { /* it ended */ } }
    process.once('exit', end)
    const tail: string[] = []
    const show = (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n')) {
        if (!line.trim()) continue
        console.log(line)
        tail.push(line)
        if (tail.length > 40) tail.shift()
      }
    }
    child.stdout.on('data', show)
    child.stderr.on('data', show)
    child.on('error', (e) => reject(new Error(`${command} did not start: ${e.message}`)))
    child.on('close', () => process.off('exit', end))
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} failed:\n${tail.join('\n')}`))))
  })
}
