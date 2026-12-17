"""Exercise packaged worker, native IndexedDB and user-selected providers without external requests."""
from priority_fixes import DIST, sync_playwright


def run(ctx):
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = sw.url.rsplit("/",1)[0]
    opts = ctx.new_page()
    opts.goto(root+"/options.html")
    sw.evaluate("""()=>{
      self.calls=[];
      self.delayNext=false;
      const native=fetch;
      chrome.permissions.contains=async()=>true;
      self.fetch=async(url,options)=>{
        if(url.startsWith("chrome-extension:"))return native(url,options);
        const u=new URL(url);
        calls.push(u.origin);
        if(u.hostname==="localhost")return Response.json({error:{message:"offline"}},{status:400});
        if(u.hostname==="translate.googleapis.com"){
          if(delayNext){ delayNext=false; await new Promise(r=>self.release=r); }
          return Response.json([[["Translated"]]]);
        }
        throw Error("External request blocked");
      };
    }""")

    def send(kind,**kw):
        return opts.evaluate("m=>chrome.runtime.sendMessage(m)",dict(type=kind,**kw))

    def settings(provider, **kw):
        opts.evaluate("ltSettings=>chrome.storage.local.set({ltSettings})",
                      dict(provider=provider,uiLang="en",fallbackProvider="auto",**kw))

    for provider in ("ollama", "custom"):
        settings(provider, customUrl="http://localhost:11434/v1/chat/completions")
        result=send("TRANSLATE_BATCH",texts=["Private line"],sourceLang="en",targetLang="vi")
        assert not result["success"],result
        assert not send("TRANSLATE_WORD",text="Bonjour",sourceLang="fr",targetLang="en")["success"]
        assert send("FETCH_TTS_AUDIO",text="Local")["localOnly"]
        assert not send("FETCH_LRCLIB_LYRICS",videoId="test")["success"]
        assert not send("CHECK_ASR_READY")["ready"]
        result=send("TRANSLATE_BATCH",texts=["日本語"],sourceLang="ja",targetLang="en",needTranslation=False,needPhonetic=True)
        assert result["phoneticStatus"]==["unsupported"],result
        result=send("TRANSLATE_BATCH",texts=["I love Xyzzqplm."],sourceLang="en",targetLang="vi",
                    needTranslation=False,needPhonetic=True,allowOnlineOov=True)
        assert "/ ⟨Xyzzqplm⟩" in result["phonetics"][0],result
    assert sw.evaluate("calls")==["http://localhost:11434"]*4,sw.evaluate("calls")
    opts.locator('[data-tab="providers"]').click()
    opts.locator("#allow-cloud").check()
    opts.wait_for_function("document.querySelector('#toast').classList.contains('show')")
    result=send("TRANSLATE_BATCH",texts=["Shared line"],sourceLang="en",targetLang="vi")
    assert result.get("fallbackUsed")=="google", result
    print("A11 local-only and explicit cloud opt-in passed")

    settings("google")
    assert send("CLEAR_CACHE")["success"]
    sw.evaluate("()=>{self.delayNext=true;self.calls=[]}")
    opts.evaluate("""()=>{window.pending=chrome.runtime.sendMessage({type:"TRANSLATE_BATCH", texts:["before"],
                     sourceLang:"en",targetLang:"vi"})}""")
    for _ in range(50):
        if sw.evaluate("!!self.release"): break
        opts.wait_for_timeout(50)
    assert sw.evaluate("!!self.release")
    assert send("CLEAR_CACHE")["success"]
    sw.evaluate("()=>release()")
    assert not opts.evaluate("pending")["success"]
    assert send("TRANSLATE_BATCH",texts=["before"],sourceLang="en",targetLang="vi")["success"]
    assert len(sw.evaluate("calls"))==2

    sw.evaluate("""async()=>{
      self.testDB=await new Promise((resolve,reject)=>{
        const req=indexedDB.open("PolySubCacheV1");
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      self.measure=()=>new Promise((resolve,reject)=>{
        const tx=testDB.transaction("translations");
        const req=tx.objectStore("translations").getAll();
        req.onsuccess=()=>resolve([req.result.length,new Blob([JSON.stringify(req.result)]).size]);
        req.onerror=()=>reject(req.error);
      });
      await new Promise((resolve,reject)=>{
        const tx=testDB.transaction("translations","readwrite");
        const store=tx.objectStore("translations");
        store.clear();
        for(let k=0;k<12139;k++)store.put({k:'test'+k,tr:'test',ts:Date.now()-2000});
        tx.oncomplete=resolve;
        tx.onabort=reject;
      });
    }""")
    before=sw.evaluate("measure()")
    assert send("TRANSLATE_BATCH",texts=["new"],sourceLang="en",targetLang="vi")["success"]
    after=sw.evaluate("measure()")
    assert after[0]==12000 and after[1]<before[1],(before,after)
    assert send("CLEAR_CACHE")["success"]
    assert sw.evaluate("measure()")[0]==0
    print("A25 IDB count / JSON bytes",before,after,"late writes and clear passed")


if __name__=="__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}", "--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as ctx:
            run(ctx)
