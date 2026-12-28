#!/usr/bin/env python3
"""Build, verify, preview and explicitly deploy the standalone site."""
from pathlib import Path
import argparse, json, os, re, shutil, subprocess, sys, uuid
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
ZERO='00000000-0000-0000-0000-000000000000'
CONF=ROOT/'wrangler.toml'
def run(argv,capture=False):
    print("+", " ".join(str(x) for x in argv),flush=True)
    return subprocess.run([str(x) for x in argv],check=True,cwd=ROOT,text=True,capture_output=capture).stdout
def configure(db_id=None,bucket=None):
    text=CONF.read_text(encoding='utf-8')
    if db_id:
        uuid.UUID(db_id)
        text=re.sub(r'^database_id = "[^"]+"',f'database_id = "{db_id}"',text,count=1,flags=re.M)
    if bucket:
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,62}',bucket):raise ValueError('Invalid R2 bucket')
        pattern=r'(?m)(^\[\[r2_buckets\]\]\s*\n\s*binding = "ASSETS_BUCKET"\s*\n\s*bucket_name = ")[^"]+(")'
        if re.search(pattern,text):text=re.sub(pattern,lambda m:m[1]+bucket+m[2],text)
        else:text+=f'\n[[r2_buckets]]\nbinding = "ASSETS_BUCKET"\nbucket_name = "{bucket}"\n'
    CONF.write_text(text,encoding='utf-8')
def d1_discover(npm):
    text=CONF.read_text(encoding='utf-8')
    name=re.search(r'^database_name = "([^"]+)"',text,re.M)[1]
    existing=json.loads(run([npm,'exec','--','wrangler','d1','list','--json'],capture=True))
    found=next((x for x in existing if x['name']==name),None)
    if not found:
        run([npm,'exec','--','wrangler','d1','create',name])
        existing=json.loads(run([npm,'exec','--','wrangler','d1','list','--json'],capture=True))
        found=next((x for x in existing if x['name']==name),None)
    if not found:raise RuntimeError('D1 database not found after creation')
    configure(found.get('uuid') or found['id'])
def main():
    p=argparse.ArgumentParser()
    group=p.add_mutually_exclusive_group();group.add_argument('--preview',action='store_true');group.add_argument('--deploy',action='store_true')
    p.add_argument('--db-id',help='Existing site D1 UUID (otherwise explicit --deploy will discover/create)')
    p.add_argument('--r2-bucket',help='Optional existing private R2 bucket')
    p.add_argument('--desktop',action='store_true',help='Also build Windows Aethi EXE')
    p.add_argument('--configure-only',action='store_true',help='Only write the specified bindings')
    p.add_argument('--site-url',default='https://aethexflow.online')
    a=p.parse_args();configure(a.db_id,a.r2_bucket)
    if a.configure_only:return
    npm=shutil.which('npm')
    if not (shutil.which('node') and npm):raise SystemExit('Install Node.js 22+ first.')
    os.environ['SITE_URL']=a.site_url
    run([npm,'ci'] if (ROOT/'package-lock.json').exists() else [npm,'install','--no-audit','--no-fund'])
    run([npm,'run','lint']);run([npm,'test']);run([sys.executable,'-m','unittest','discover','-s','test','-p','test_*.py']);run([npm,'run','build'])
    if a.desktop:run([sys.executable,ROOT/'desktop'/'build.py'])
    if a.deploy:
        if ZERO in CONF.read_text():d1_discover(npm)
        run([npm,'run','db:remote']);run([npm,'exec','--','wrangler','deploy'])
        print('Set server secrets with wrangler secret put OWNER_BOOTSTRAP_TOKEN and wrangler secret put GEMINI_API_KEY. Never place tokens in frontend.')
    elif a.preview:
        run([npm,'run','db:local']);run([npm,'exec','--','wrangler','dev'])
    else:print('Build finished:',ROOT/'dist')
if __name__=='__main__':main()
