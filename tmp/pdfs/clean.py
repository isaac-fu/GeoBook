from pathlib import Path
import re
for p in Path('tmp/pdfs').glob('ch*.txt'):
 t=p.read_text(encoding='utf-8')
 t=re.sub(r'\d+\.\d+ Silberschatz, Galvin and Gagne ©2018Operating System Concepts –10thEdition','',t)
 t=t.replace('\uf06e','*').replace('\uf06c','-').replace('\uf034','>')
 p.with_suffix('.clean').write_text(t,encoding='utf-8')
