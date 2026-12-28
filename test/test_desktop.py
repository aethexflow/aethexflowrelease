import tempfile,os,sys,pathlib,unittest,json,hashlib,hmac,time,uuid
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'desktop'))
from aethi_hub import Agent,render_timeline_bundle,AETHI_VERSION
import zipfile,subprocess,shutil

class DesktopTest(unittest.TestCase):
 def test_signature_local_execution_and_scope(self):
  with tempfile.TemporaryDirectory() as d:
   os.environ["AETHI_DATA_DIR"]=d
   device=str(uuid.uuid4());token="a"*64
   a=Agent({"device_id":device,"url":"https://test.invalid","allow":["sleep","env_scan","file_list"],"workspace":d},token)
   payload={"id":str(uuid.uuid4()),"device":device,"kind":"task","payload":{"steps":[{"action":"sleep","seconds":0.01},{"action":"env_scan"},{"action":"file_list","path":"."}]},"ts":int(time.time()),"nonce":"test"}
   wire=json.dumps(payload);sig=hmac.new(hashlib.sha256(token.encode()).hexdigest().encode(),wire.encode(),hashlib.sha256).hexdigest()
   command=a.verify({"wire":wire,"sig":sig});result=a.execute(command)
   self.assertTrue(result["ok"]);self.assertEqual(result["completed"],3)
   self.assertEqual(AETHI_VERSION,"1.0.0")
   with self.assertRaises(ValueError):a.verify({"wire":wire,"sig":"invalid"})
   with self.assertRaises(ValueError):a.execute({"kind":"task","payload":{"steps":[{"action":"file_list","path":".."}]}})
   with self.assertRaises(ValueError):a.execute({"kind":"task","payload":{"steps":[{"action":"run_cmd","args":["whoami"]}]}})

 def test_dynamic_fs_primitives_and_guardrails(self):
  with tempfile.TemporaryDirectory() as d:
   os.environ["AETHI_DATA_DIR"]=d
   device=str(uuid.uuid4());token="b"*64
   allow=["fs_list","fs_read","fs_write","fs_mkdir","fs_copy","fs_move","fs_delete_trash","ui_semantic_map","ui_match_semantic"]
   a=Agent({"device_id":device,"url":"https://test.invalid","allow":allow,"workspace":d},token)
   # Seed RAM-only semantic rules (no disk dump)
   a.ram_dataset={
    "uiDataset":[
     {"semanticRole":"composer","labelAliases":["message","prompt"],"riskTier":"safe","confidence":0.92},
     {"semanticRole":"send_action","labelAliases":["send","submit"],"riskTier":"confirm_required","confidence":0.92},
    ],
    "recipes":[],"errorPatterns":[],"datasetVersion":1
   }
   res=a.execute({"id":"1","kind":"task","payload":{"steps":[
    {"action":"fs_mkdir","path":"notes"},
    {"action":"fs_write","path":"notes/a.txt","content":"hello aethi v1"},
    {"action":"fs_read","path":"notes/a.txt"},
    {"action":"fs_copy","src":"notes/a.txt","dest":"notes/b.txt"},
    {"action":"fs_move","src":"notes/b.txt","dest":"notes/c.txt"},
   ]}})
   self.assertTrue(res["ok"]);self.assertEqual(res["completed"],5)
   self.assertEqual(res["results"][2]["text"],"hello aethi v1")
   # Delete without user confirmation MUST pause
   blocked=a.execute({"id":"2","kind":"task","payload":{"steps":[{"action":"fs_delete_trash","path":"notes/c.txt"}]}})
   self.assertFalse(blocked["ok"]);self.assertTrue(blocked["paused"]);self.assertEqual(blocked["error"],"confirmation_required")
   # Delete WITH user confirmation moves to .aethi_trash safely
   trashed=a.execute({"id":"3","kind":"task","payload":{"steps":[{"action":"fs_delete_trash","path":"notes/c.txt","user_confirmed":True}]}})
   self.assertTrue(trashed["ok"]);self.assertTrue(trashed["results"][0]["verified"])
   # Overwrite without confirmation MUST pause
   ov=a.execute({"id":"4","kind":"task","payload":{"steps":[{"action":"fs_write","path":"notes/a.txt","content":"new"}]}})
   self.assertFalse(ov["ok"]);self.assertEqual(ov["error"],"overwrite_confirmation_required")
   # Semantic matching: single unambiguous match + confirm flag
   sm=a.match_semantic([{"role":"button","name":"Send"}],"send_action")
   self.assertTrue(sm["ok"]);self.assertTrue(sm["requireUserConfirm"])
   # Semantic matching: multiple matches MUST pause (no guessing)
   amb=a.match_semantic([{"role":"button","name":"Send"},{"role":"button","name":"Submit"}],"send_action")
   self.assertFalse(amb["ok"]);self.assertEqual(amb["reason"],"multiple_matches")

 @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'),'FFmpeg and FFprobe required')
 def test_real_video_audio_caption_render(self):
  with tempfile.TemporaryDirectory() as d:
   d=pathlib.Path(d);clip=d/'clip.mp4';bundle=d/'test.zip';output=d/'output.mp4'
   subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','1','-c:v','libx264','-c:a','aac',str(clip)],check=True)
   with zipfile.ZipFile(bundle,'w') as z:
    z.write(clip,'assets/clip.mp4')
    z.writestr('timeline.json',json.dumps({'aspect':'640x360','assets':[{'id':'x','kind':'video','file':'assets/clip.mp4'}],'clips':[{'track':'video','assetId':'x','startSec':0,'durationSec':1},{'track':'text','textContent':'RENDER TEST','startSec':0,'durationSec':1}]}))
   result=render_timeline_bundle(bundle,output)
   self.assertEqual(result['audioTracks'],1)
   info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(output)]))
   self.assertEqual({s['codec_type'] for s in info['streams']},{'audio','video'})
   self.assertAlmostEqual(float(info['format']['duration']),1,places=1)
   self.assertGreater(result['bytes'],1000)

if __name__=="__main__":unittest.main()
