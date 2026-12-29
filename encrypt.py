"""取り込み結果を暗号化して data.json を作る。使い方: python3 encrypt.py <orders.json等があるフォルダ>"""
import sys,json,os,base64
from cryptography.hazmat.primitives import serialization,hashes
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
here=os.path.dirname(os.path.abspath(__file__)); src=sys.argv[1]
cfg=json.load(open(os.path.join(here,'config.json')))
data={n:json.load(open(os.path.join(src,n+'.json'),encoding='utf-8'))['rows'] for n in('orders','products','sync','lines','english')}
data.update(title=os.environ.get('PAGE_TITLE','発送状況'),sheet=os.environ.get('SHEET_URL',''),work=os.environ.get('WORK_URL',''),sender=dict(ja=os.environ.get('SENDER_JA',''),en=os.environ.get('SENDER_EN','')))
pub=serialization.load_der_public_key(base64.b64decode(cfg['pub']))
key=AESGCM.generate_key(256); iv=os.urandom(12); e=lambda b:base64.b64encode(b).decode()
ct=AESGCM(key).encrypt(iv,json.dumps(data,ensure_ascii=False).encode(),None)
json.dump(dict(v=1,key=e(pub.encrypt(key,padding.OAEP(padding.MGF1(hashes.SHA256()),hashes.SHA256(),None))),iv=e(iv),ct=e(ct)),open(os.path.join(here,'data.json'),'w'))
print('data.json',len(data['orders']),'件')
