// Step 1 of npm run demo:video: one WAV per narration line, and demo-video/audio/durations.json (the recorder waits
// for each line). Uses the speech engine built into Windows, offline: `onecore [voice]` (default Microsoft Mark),
// or `sapi` for the older desktop voices.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEGMENTS } from './narration.mjs';

const OUT = fileURLToPath(new URL('../../demo-video/audio/', import.meta.url));
fs.mkdirSync(OUT, { recursive: true });
const [engine = 'onecore', voiceArg] = process.argv.slice(2);

function wavSeconds(file) {
  const b = fs.readFileSync(file);
  const byteRate = b.readUInt32LE(28);
  let p = 12;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4);
    const size = b.readUInt32LE(p + 4);
    if (id === 'data') return Math.min(size, b.length - p - 8) / byteRate;
    p += 8 + size + (size % 2);
  }
  throw new Error('no data chunk in ' + file);
}

const durations = {};
if (engine === 'onecore') {
  // Windows OneCore voice (built in), through the WinRT speech API.
  const voiceName = voiceArg || 'Microsoft Mark';
  const list = SEGMENTS.map((s) => ({ file: path.join(OUT, s.id + '.wav'), text: s.say }));
  const json = path.join(OUT, 'onecore-input.json');
  fs.writeFileSync(json, JSON.stringify(list), 'utf8');
  const ps = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$synth.Voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -eq '${voiceName}' } | Select-Object -First 1
$synth.Options.SpeakingRate = 0.96
$items = Get-Content -Raw -Encoding UTF8 '${json}' | ConvertFrom-Json
foreach ($i in $items) {
  $stream = Await ($synth.SynthesizeTextToStreamAsync($i.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $size = [uint32]$stream.Size
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  Await ($reader.LoadAsync($size)) ([uint32]) | Out-Null
  $bytes = New-Object byte[] $size
  $reader.ReadBytes($bytes)
  [IO.File]::WriteAllBytes($i.file, $bytes)
}
"voice: " + $synth.Voice.DisplayName`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
  for (const s of SEGMENTS) durations[s.id] = wavSeconds(path.join(OUT, s.id + '.wav'));
} else {
  // Windows built-in desktop voice, only to test the pipeline.
  const list = SEGMENTS.map((s) => ({ file: path.join(OUT, s.id + '.wav'), text: s.say }));
  const json = path.join(OUT, 'sapi-input.json');
  fs.writeFileSync(json, JSON.stringify(list), 'utf8');
  const ps = `Add-Type -AssemblyName System.Speech; $items = Get-Content -Raw -Encoding UTF8 '${json}' | ConvertFrom-Json;
    foreach ($i in $items) { $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Zira Desktop');
    $s.SetOutputToWaveFile($i.file); $s.Speak($i.text); $s.Dispose() }`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
  for (const s of SEGMENTS) durations[s.id] = wavSeconds(path.join(OUT, s.id + '.wav'));
}
fs.writeFileSync(path.join(OUT, 'durations.json'), JSON.stringify({ engine, durations }, null, 2));
const total = Object.values(durations).reduce((a, b) => a + b, 0);
console.log('segments:', SEGMENTS.length, 'speech total:', total.toFixed(1) + ' s');
