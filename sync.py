import json,sys,os,re,datetime as dt
# 使い方: python3 sync.py list_a.json list_j.json list_m.json order_a.json order_q.json ship.json products.json english.json stock.json
# 各ファイルは get_values の結果。氏名・住所・電話・メールの列は読み込まない。
NOW=dt.datetime.now(dt.timezone(dt.timedelta(hours=9)))
if os.environ.get('SYNC_NOW'): NOW=dt.datetime.fromisoformat(os.environ['SYNC_NOW'])
def load(p,n,heads):
    t=open(p,encoding='utf-8').read(); v=json.loads(t[t.index('{'):t.rindex('}')+1]).get('values',[])
    if not v or [str(x) for x in v[0][:len(heads)]]!=heads: sys.exit('見出しが想定と違います: %s %s'%(p,v[:1]))
    return [(r+['']*n)[:n] for r in v[1:]]
def day(s):
    m=re.match(r'(\d{4})[/-](\d{1,2})[/-](\d{1,2})',str(s)); return '%04d-%02d-%02d'%tuple(map(int,m.groups())) if m else None
def num(s):
    try: return int(float(str(s).replace(',','')))
    except ValueError: return 0
f=sys.argv[1:10]
if len(f)!=9: sys.exit('ファイルは9つ必要です')
A=load(f[0],6,['発送ID','注文番号','状態','配送方法','確認','発送開始日'])
J=load(f[1],1,['国'])
M=load(f[2],8,['内容','同梱する非売品','点数','追跡番号','発送日','追跡ページ','メールの言語','同じ方の別注文'])
O=load(f[3],7,['入力結果（自動）','状態（自動）','追跡番号（自動）','注文番号＊','注文日','商品＊（選択）','数量＊'])
Q=load(f[4],7,['商品コード','区分','商品の配送','発送ID'])
S=load(f[5],7,['発送ID','追跡番号','発送日','検品者','配送方法の変更','メール送信日時','入力チェック'])
P=load(f[6],16,['商品コード','JAN','区分','商品','柄コード','柄名'])
E=load(f[7],2,['日本語'])
T=load(f[8],12,['商品コード','区分','商品','柄','入庫数（累計）','調整（±）','注文累計','出荷済','未出荷','在庫数','注文分を引いた残り','判定'])
inv={r[0]:(num(r[9]),num(r[10])) for r in T if r[0] and str(r[9])!=''}
get=lambda L,i,n:L[i] if i<len(L) else ['']*n
today=NOW.date(); odate={}; bad={}
for i,r in enumerate(O):
    if r[3]:
        if day(r[4]): odate.setdefault(r[3],day(r[4]))
        if r[0] not in('','OK'): bad.setdefault(r[3],r[0])
ship={}
for r in S:
    if r[0]: ship.setdefault(r[0],r)
rows=[];ids={}
for i,a in enumerate(A):
    if not a[0]: continue
    j=get(J,i,1); m=get(M,i,8); s=ship.get(a[0],['']*7); st=a[2]; todo=[]
    wait=None
    if st=='入力不備': todo.append(bad.get(a[1],'入力不備'))
    if st not in('発送済','入荷待ち') and a[4]: todo.append(a[4])
    if st=='入荷待ち' and day(a[5]) and day(a[5])<today.isoformat(): todo.append('入荷予定日を過ぎています')
    if st=='発送待ち':
        b=max(x for x in (day(a[5]),odate.get(a[1]),'0001-01-01') if x); wait=max(0,(today-dt.date.fromisoformat(b)).days) if b>'0001-01-02' else None
        if wait is not None and wait>=3: todo.append('発送待ち%d日'%wait)
    if s[1] and s[6] not in('','OK'): todo.append(s[6])
    # メールは追跡番号を入れた翌朝9時ごろに自動で送る。10時を過ぎても未送信なら知らせる
    if st=='発送済' and not s[5] and day(m[4]) and NOW.replace(tzinfo=None)>dt.datetime.fromisoformat(day(m[4]))+dt.timedelta(days=1,hours=10): todo.append('メール未送信')
    ids[a[0]]=st
    rows.append(dict(id=a[0],order=a[1],status=st,todo='、'.join(todo),method=a[3],items=m[0],gifts=m[1],qty=num(m[2]),
        area='国内' if j[0]=='日本' else '海外',order_date=odate.get(a[1]),start=day(a[5]),shipped=day(m[4]),tracking=m[3],url=m[5] if str(m[5]).startswith('https://') else '',mailed=s[5],wait=wait,other=m[7]))
need={};ready={};done={};stock={};lines=[]
for i,q in enumerate(Q):
    if not q[0] or not q[3]: continue
    o=get(O,i,7); n=num(o[6]); st=ids.get(q[3])
    name=(o[5].split('｜')+[''])[:2]
    lines.append(dict(id=q[3],order=o[3],code=q[0],product=name[0],design=name[1],qty=n,gifts=[x.strip() for x in str(q[5]).split(',') if x.strip()]))
    for c in [q[0]]+[x.strip() for x in str(q[5]).split(',') if x.strip()]:
        if st=='発送済': done[c]=done.get(c,0)+n
        else:
            need[c]=need.get(c,0)+n
            if st=='発送待ち': ready[c]=ready.get(c,0)+n
            if st=='入荷待ち': stock[c]=stock.get(c,0)+n
prod=[dict(code=p[0],kind=p[2],product=p[3],design=p[5],total=need.get(p[0],0)+done.get(p[0],0),need=need.get(p[0],0),ready=ready.get(p[0],0),done=done.get(p[0],0),stock=stock.get(p[0],0),inv=inv.get(p[0],(None,None))[0],left=inv.get(p[0],(None,None))[1]) for p in P if p[0]]
half=sum(1 for r in O if r[0] not in('','OK') and (not r[3] or not r[5]))
lost=sum(1 for r in S if (r[0] or r[1]) and r[0] not in ids)
sync=[dict(at=NOW.strftime('%Y-%m-%d %H:%M'),today=today.isoformat(),half=half,lost=lost,orders=len({r['order'] for r in rows}),parcels=len(rows))]
english=[dict(ja=e[0],en=e[1]) for e in E if e[0] and e[1]]
for n,x in(('orders',rows),('products',prod),('sync',sync),('lines',lines),('english',english)): json.dump({'rows':x},open(n+'.json','w',encoding='utf-8'),ensure_ascii=False)
json.dump({'at':NOW.isoformat(timespec='seconds'),'by':'定期取り込み'},open('updated.json','w'),ensure_ascii=False)
print(json.dumps(dict(sync[0],status={k:sum(r['status']==k for r in rows) for k in('入力不備','発送日前','入荷待ち','発送待ち','発送済')},todo=sum(bool(r['todo']) for r in rows),products=len(prod),stocked=len(inv),short=sum(1 for v in inv.values() if v[1]<0)),ensure_ascii=False))
