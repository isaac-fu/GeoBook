from pathlib import Path
from pypdf import PdfReader
out=Path('tmp/pdfs')
for n in range(8,15):
 p=Path(f'C:/Users/user/Downloads/cs149_slides/ch{n:02}.pdf')
 r=PdfReader(p)
 txt='\n'.join(f'\n--- PAGE {i+1} ---\n'+(x.extract_text() or '') for i,x in enumerate(r.pages))
 (out/f'ch{n:02}.txt').write_text(txt,encoding='utf-8')
 print(f'ch{n:02}: {len(r.pages)} pages, {len(txt)} chars\n{txt[:1600]}\n')
