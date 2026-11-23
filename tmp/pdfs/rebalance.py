from pathlib import Path
p=Path('tmp/pdfs/build_guide.py')
s=p.read_text(encoding='utf-8').replace('margin=23','margin=20').replace('colgap=12','colgap=10').replace('leading=fs*1.12','leading=fs*1.10')
pos=s.index('W,H=612,792')
s=s[:pos]+'''# Continue chapters across columns to use the entire two-page area.
c8,c9,c10,c11,c12,c14=cols
cols=[
 c8+c9[:3],
 [('H','09  MAIN MEMORY / CONT.')]+c9[3:]+c10[:2],
 [('H','10  VIRTUAL MEMORY / CONT.')]+c10[2:],
 c11+c12[:2],
 [('H','12  I/O SYSTEMS / CONT.')]+c12[2:]+c14[:2],
 [('H','14  IMPLEMENTATION / CONT.')]+c14[2:]
]

'''+s[pos:]
s=s.replace('fs=7.5','fs=7.3')
p.write_text(s,encoding='utf-8')
prefix=s[:s.index('# All body text')]
Path('tmp/pdfs/measure.py').write_text(prefix+"\nfor fs in [7.2,7.3,7.4]:\n print(fs,[round(prepare(b,fs)[1],1) for b in cols])",encoding='utf-8')
