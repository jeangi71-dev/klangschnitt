# Erklärvideo zusammenschneiden: je Szene Bild + gesprochener Text (Hedda), am Schluss das Ergebnis-Lied
Set-Location $PSScriptRoot
$zeile = Get-Content szenen.json -Encoding utf8 | Where-Object { $_.StartsWith('[') } | Select-Object -Last 1
$sz = $zeile | ConvertFrom-Json
Add-Type -AssemblyName System.Speech
$tts = New-Object System.Speech.Synthesis.SpeechSynthesizer
$tts.SelectVoice('Microsoft Hedda Desktop')
$tts.Rate = 0
New-Item -ItemType Directory -Force clips | Out-Null
$ff = node -e "process.stdout.write(require('ffmpeg-static'))"
$liste = @()
function Dauer-Von($wav) {
  $b = [IO.File]::ReadAllBytes($wav)
  $byteRate = [BitConverter]::ToInt32($b, 28)
  return ($b.Length - 44) / $byteRate
}
for ($i = 0; $i -lt $sz.Count; $i++) {
  $s = $sz[$i]
  $n = '{0:D2}' -f ($i + 1)
  $wav = "$PWD\clips\stimme-$n.wav"
  $tts.SetOutputToWaveFile($wav)
  $tts.Speak($s.sprecher)
  $tts.SetOutputToNull()
  $sprech = Dauer-Von $wav
  $aus = "$PWD\clips\clip-$n.mp4"
  $v = "[0]scale=-2:1080,pad=1920:1080:(ow-iw)/2:0:color=0x14161b,fade=in:st=0:d=0.3,format=yuv420p[v]"
  if ($s.musik) {
    $d = [Math]::Round($sprech + 0.6 + 39, 2)
    $fc = "$v;[1]aresample=44100,aformat=channel_layouts=stereo,apad=pad_dur=0.6,atrim=end=$([Math]::Round($sprech + 0.6, 2))[st];[2]aresample=44100,aformat=channel_layouts=stereo,afade=t=out:st=36:d=3,atrim=end=39,apad[mu];[st][mu]concat=n=2:v=0:a=1[a]"
    & $ff -v error -y -loop 1 -framerate 30 -i $s.datei -i $wav -i $s.musik -filter_complex $fc -map "[v]" -map "[a]" -t $d -c:v libx264 -preset veryfast -tune stillimage -r 30 -c:a aac -b:a 192k $aus
  } else {
    $d = [Math]::Round($sprech + 0.9, 2)
    & $ff -v error -y -loop 1 -framerate 30 -i $s.datei -i $wav -filter_complex "$v;[1]aresample=44100,aformat=channel_layouts=stereo,apad[a]" -map "[v]" -map "[a]" -t $d -c:v libx264 -preset veryfast -tune stillimage -r 30 -c:a aac -b:a 192k $aus
  }
  "Szene $n fertig ($d s)"
  $liste += "file 'clip-$n.mp4'"
}
$liste | Set-Content clips\liste.txt -Encoding ascii
& $ff -v error -y -f concat -safe 0 -i clips\liste.txt -c copy -movflags +faststart "Erklaervideo.mp4"
& $ff -hide_banner -i Erklaervideo.mp4 2>&1 | Select-String "Duration"
"{0:N1} MB" -f ((Get-Item Erklaervideo.mp4).Length / 1MB)
