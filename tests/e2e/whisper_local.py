"""Optional Windows smoke test. Supply a local Whisper tiny.en safetensors folder.
Requires transformers, torch, numpy and an installed en-US System.Speech voice.
Audio stays on-device. The worker's HTTP transport is replaced for this test.
"""
import base64
import subprocess
import sys
import time
import numpy as np
import torch
from transformers import WhisperForConditionalGeneration, WhisperProcessor
from priority_fixes import DIST, WATCH, player_html, sync_playwright


def sentence():
    script = """
    Add-Type -AssemblyName System.Speech
    $speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $us = $speaker.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 1
    $speaker.SelectVoice($us.VoiceInfo.Name)
    $buffer = New-Object System.IO.MemoryStream
    $speaker.SetOutputToWaveStream($buffer)
    $speaker.Speak('The weather is beautiful today.')
    $speaker.SetOutputToNull()
    $speaker.Dispose()
    [Convert]::ToBase64String($buffer.ToArray())
    $buffer.Dispose()
    """
    audio=subprocess.check_output(["powershell.exe","-NoProfile","-NonInteractive","-Command",script]).strip()
    assert base64.b64decode(audio)[:4]==b"RIFF"
    return audio.decode("ascii")


def run(ctx, model, processor):
    html=player_html()
    html=html[:html.index("base64,")+7]+sentence()+html[html.index('"></video>'):]
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html",body=html) if r.request.url==WATCH else r.abort())
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    sw.evaluate("""()=>{
      chrome.permissions.contains=async()=>true;
      self.fetch=async(url,opts)=>{
        if(!url.startsWith("http://localhost:8000/"))throw Error("unexpected destination");
        const file=opts.body.get('file');
        self.recorded=Array.from(new Uint8Array(await file.arrayBuffer()));
        return new Promise(resolve=>self.finish=text=>resolve(Response.json({text})));
      }
    }""")
    opts=ctx.new_page()
    opts.goto(sw.url.rsplit("/",1)[0]+"/options.html")
    opts.evaluate("""()=>chrome.storage.local.set({ltAppearance:{showOrig:true,showTrans:false},
        ltSettings:{whisperMode:'local',whisperLang:'en'}})""")
    page=ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("(window.v=document.querySelector('video')).readyState>=2")
    tab=opts.evaluate("async url=>(await chrome.tabs.query({url}))[0].id",WATCH)

    def send(kind="GET_STATE"):
        return opts.evaluate("([id,type])=>chrome.tabs.sendMessage(id,{type},{frameId:0})",[tab,kind])

    send("TOGGLE_AI_ASR")
    for _ in range(50):
        if send()["aiAsrActive"]:break
        page.wait_for_timeout(50)
    assert send()["aiAsrActive"]
    page.evaluate("()=>v.play()")
    page.wait_for_function("v.ended",timeout=10000)
    for _ in range(60):
        if sw.evaluate("!!self.finish"):break
        page.wait_for_timeout(50)
    pcm=opts.evaluate("""async bytes=>{
      const ctx=new OfflineAudioContext(1,1,16000);
      const buffer=await ctx.decodeAudioData(new Uint8Array(bytes).buffer);
      return Array.from(buffer.getChannelData(0));
    }""",sw.evaluate("self.recorded"))
    start=time.monotonic()
    inputs=processor(np.array(pcm,dtype=np.float32),sampling_rate=16000,return_tensors="pt",return_attention_mask=True)
    with torch.inference_mode():
        result=model.generate(inputs.input_features,attention_mask=inputs.attention_mask)
    text=processor.batch_decode(result,skip_special_tokens=True)[0].strip()
    print("Decoded seconds",len(pcm)/16000,"inference seconds",round(time.monotonic()-start,3),"transcript",text)
    sw.evaluate("text=>finish(text)",text)
    for _ in range(50):
        if send()["subtitles"]:break
        page.wait_for_timeout(50)
    items=send()["subtitles"]
    assert items and items[0]["text"]==text,items
    assert text.lower().rstrip(".") == "the weather is beautiful today",text
    print("Whisper result reached timeline",items[0]["startMs"],items[0]["endMs"])
    send("TOGGLE_AI_ASR")


if __name__=="__main__":
    torch.set_num_threads(3)
    processor=WhisperProcessor.from_pretrained(sys.argv[1],local_files_only=True)
    model=WhisperForConditionalGeneration.from_pretrained(sys.argv[1],local_files_only=True,use_safetensors=True)
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("",headless=True,channel="chromium",args=[
            f"--disable-extensions-except={DIST}",f"--load-extension={DIST}","--mute-audio",
            # Isolate the synthetic media clock from the host audio device.
            # MediaRecorder still captures the video element's real stream.
            "--disable-audio-output",
            "--autoplay-policy=no-user-gesture-required","--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as ctx:
            run(ctx,model,processor)
