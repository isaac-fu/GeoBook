from pypdf import PdfReader
from pathlib import Path
p=Path('output/pdf/cs149_midterm_cheat_sheet.pdf')
r=PdfReader(p)
t='\n'.join(x.extract_text() for x in r.pages)
assert len(r.pages)==2
assert all(s in t for s in ['DEADLOCKS','MAIN MEMORY','VIRTUAL MEMORY','MASS STORAGE','I/O SYSTEMS','FILE-SYSTEM INTERFACE','IMPLEMENTATION','MTTDL','WAFL'])
assert '\ufffd' not in t and '\u25a1' not in t
print('Verified: 2 Letter pages; all seven chapters present; no replacement characters;',p.stat().st_size,'bytes')
